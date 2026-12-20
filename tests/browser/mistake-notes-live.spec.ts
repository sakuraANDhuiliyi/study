import { expect, test } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { localGradingReview } from '../helpers/grading-fixture';

test.skip(!localGradingReview(), '需要隔离 PostgreSQL、种子账号与本机生产构建');
test.use({ actionTimeout: 12000 });

for (const width of [1440, 390]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`错题跨页导出、转存与笔记持久化 · ${width}px ${colorScheme}`, async ({ page }) => {
      const db = new PrismaClient();
      const tag = randomUUID().slice(0, 8);
      const course = await db.course.create({
        data: {
          title: '错因专题 ' + tag,
          teacherId: 'u-teacher',
          organizationId: 'org-demo',
          status: 'PUBLISHED',
        },
      });
      const prefix = '题干 ' + tag + ' ';
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      const title = '错题总结 ' + tag;
      try {
        await db.enrollment.create({ data: { courseId: course.id, userId: 'u-student' } });
        for (let i = 0; i < 11; i++) {
          const question = await db.question.create({
            data: {
              organizationId: 'org-demo',
              creatorId: 'u-teacher',
              courseId: course.id,
              practiceEnabled: true,
              versions: {
                create: {
                  version: 1,
                  type: 'single',
                  stem: prefix + i,
                  options: [
                    { id: 'A', text: '先理解题意' },
                    { id: 'B', text: '跳过分析' },
                  ],
                  answer: 'A',
                  explanation: '应先明确条件',
                  rules: {},
                  scoreCents: 500,
                  knowledgePoints: ['问题分析'],
                  tags: [],
                  children: [],
                },
              },
            },
            include: { versions: true },
          });
          await db.mistakeRecord.create({
            data: {
              userId: 'u-student',
              courseId: course.id,
              questionId: question.id,
              lastAnsweredAt: new Date(Date.now() - i * 60_000),
            },
          });
          if (i === 0) {
            const fixed = question.versions[0];
            await db.practiceSession.create({
              data: {
                courseId: course.id,
                organizationId: 'org-demo',
                userId: 'u-student',
                status: 'completed',
                snapshot: [
                  {
                    id: fixed.id,
                    questionId: question.id,
                    stem: fixed.stem,
                    answer: fixed.answer,
                    explanation: fixed.explanation,
                    knowledgePoints: fixed.knowledgePoints,
                  },
                ],
                answers: {
                  create: {
                    questionVersionId: fixed.id,
                    questionId: question.id,
                    value: 'B',
                    correct: false,
                    scoreCents: 0,
                  },
                },
              },
            });
          }
        }
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.emulateMedia({ colorScheme });
        const login = await page.request.post('/api/auth/login', {
          data: { username: 'student', password: process.env.DEV_SEED_PASSWORD },
        });
        expect(login.status()).toBe(201);
        await page.goto('/notes');
        await expect(page.getByRole('button', { name: '新建笔记', exact: false })).toBeVisible();
        await page.goto('/practice?tab=mistakes');
        await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
        await page.getByRole('combobox', { name: '课程筛选' }).fill(course.title);
        await page.locator('.ant-select-dropdown:visible').getByText(course.title, { exact: true }).click();
        const record =
          width === 390
            ? page.getByRole('list', { name: '错题列表' }).getByRole('listitem')
            : page.locator('tr.ant-table-row');
        await expect(record).toHaveCount(10);
        await expect(record.first()).toContainText(prefix + '0');
        await expect(record.filter({ hasText: prefix + '10' })).toHaveCount(0);
        const downloadPromise = page.waitForEvent('download');
        await page.getByRole('button', { name: '导出错题 Markdown' }).click();
        const download = await downloadPromise;
        expect(download.suggestedFilename()).toBe('我的错题本.md');
        const file = await readFile((await download.path())!, 'utf8');
        expect(file).toContain('共 11 道错题');
        expect(file).toContain(prefix + '10');
        expect(file).toContain(course.title);
        expect(file).not.toContain('高等数学');
        await record.first().getByRole('button', { name: '转存为笔记' }).click();
        const editor = page.getByRole('dialog', { name: '新建独立笔记' });
        await expect(editor.getByLabel('笔记标题')).toHaveValue('错题复盘 · ' + prefix + '0');
        await expect(editor.getByLabel('分类', { exact: false })).toHaveValue('错题整理');
        const body = editor.getByLabel('笔记内容');
        const source = await body.inputValue();
        for (const value of [
          course.title,
          '问题分析',
          '我的作答\n\nB',
          '正确答案\n\nA',
          '应先明确条件',
          '我的错因总结',
        ])
          expect(source).toContain(value);
        if (process.env.UI_ROUND7_ARTIFACTS) {
          // Wait for the portal's zoom transition to settle before recording the editor.
          await expect(editor).not.toHaveClass(/ant-zoom-(?:appear|enter)/);
          await expect(editor).toHaveCSS('opacity', '1');
          await expect(editor.getByLabel('笔记标题')).toBeInViewport();
          await page.screenshot({
            path: join(process.env.UI_ROUND7_ARTIFACTS, `mistake-note-${width}-${colorScheme}.png`),
          });
        }
        await editor.getByLabel('笔记标题').fill(title);
        await body.fill(source + '先列出题目约束。');
        const saved = page.waitForResponse(
          (r) => new URL(r.url()).pathname === '/api/notes/standalone' && r.request().method() === 'POST',
        );
        await editor.getByRole('button', { name: '保存笔记' }).click();
        expect((await saved).status()).toBe(201);
        const stored = await db.standaloneNote.findFirstOrThrow({
          where: { organizationId: 'org-demo', userId: 'u-student', title },
        });
        expect(stored.body).toBe(source + '先列出题目约束。');
        await expect(page.getByText('错题已保存到独立笔记')).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
        await page.getByRole('link', { name: '前往我的笔记' }).click();
        await expect(page.locator('.note-card').filter({ hasText: title })).toBeVisible();
        await page.reload();
        await expect(page.locator('.note-card').filter({ hasText: title })).toBeVisible();
        expect(errors).toEqual([]);
      } finally {
        await db.standaloneNote.deleteMany({
          where: { organizationId: 'org-demo', userId: 'u-student', title },
        });
        await db.practiceSession.deleteMany({ where: { courseId: course.id } });
        await db.mistakeRecord.deleteMany({ where: { courseId: course.id } });
        await db.questionVersion.deleteMany({ where: { question: { courseId: course.id } } });
        await db.question.deleteMany({ where: { courseId: course.id } });
        await db.enrollment.deleteMany({ where: { courseId: course.id } });
        await db.course.delete({ where: { id: course.id } });
        await db.$disconnect();
      }
    });
  }
}
