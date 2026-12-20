import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { gradingFixture, localGradingReview } from '../helpers/grading-fixture';

test.skip(!localGradingReview(), '教师工作流需要本机隔离 PostgreSQL 和真实服务');

async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
}

for (const width of [1440, 390]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`教师题库、组卷预设、复核筛选及移动卡片 · ${width}px ${theme}`, async ({ page }) => {
      test.setTimeout(100000);
      const capture = async (section: string) => {
        if (process.env.UI_ROUND6_CAPTURE_DIR)
          await page.screenshot({
            path: join(process.env.UI_ROUND6_CAPTURE_DIR, `${section}-populated-${width}-${theme}.png`),
            animations: 'disabled',
          });
      };
      const db = new PrismaClient();
      const f = await gradingFixture(db);
      const scope = { organizationId: f.c.organizationId, courseId: f.c.id, creatorId: f.c.teacherId };
      const question = await db.question.create({
        data: {
          ...scope,
          versions: {
            create: {
              version: 1,
              type: 'short',
              stem: '解释事务的一致性',
              options: [],
              answer: '满足约束',
              rules: {},
              children: [],
              knowledgePoints: ['事务'],
              tags: [],
              scoreCents: 10000,
            },
          },
        },
        include: { versions: true },
      });
      const paper = await db.paper.create({
        data: {
          ...scope,
          title: '事务专题整卷',
          totalCents: 10000,
          items: { create: { position: 1, questionVersionId: question.versions[0].id } },
        },
      });
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      try {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.emulateMedia({ colorScheme: theme });
        expect(
          (
            await page.request.post('/api/auth/login', {
              data: { username: 'teacher', password: process.env.DEV_SEED_PASSWORD },
            })
          ).status(),
        ).toBe(201);
        await page.goto('/questions?courseId=' + f.c.id);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        const item =
          width === 390
            ? page.getByRole('list', { name: '题目管理' }).getByRole('listitem')
            : page.locator('tr.ant-table-row');
        await expect(item).toContainText('解释事务的一致性');
        await expect(item).toContainText('100 分');
        for (const name of ['编辑', '复制', '停用'])
          await expect(item.getByRole('button', { name, exact: true })).toBeVisible();
        if (width === 390) {
          await expect(page.getByRole('table')).toHaveCount(0);
          await page.getByRole('button', { name: '更多操作' }).click();
          await expect(page.getByRole('button', { name: '导入 / 导出' })).toBeVisible();
          await page.getByRole('button', { name: '更多操作' }).click();
        } else {
          expect(
            await item.locator('td.question-score').evaluate((e) => getComputedStyle(e).whiteSpace),
          ).toBe('nowrap');
        }
        await fits(page);
        await capture('questions');
        await page.getByRole('tab', { name: '固定版本试卷' }).click();
        const examPaper =
          width === 390
            ? page.getByRole('list', { name: '固定版本试卷' }).getByRole('listitem')
            : page.locator('tr.ant-table-row');
        await expect(examPaper).toContainText(paper.title);
        await capture('papers');
        await fits(page);

        await page.goto('/ai-authoring?courseId=' + f.c.id);
        await expect(page.getByRole('button', { name: '生成出题草稿' })).toBeInViewport({ ratio: 1 });
        const summary = page.locator('output[aria-label="出题汇总"]');
        await expect(summary).toHaveText('共 3 题 · 6 分');
        await capture('authoring');
        await page.getByRole('button', { name: '随堂小测' }).click();
        await expect(summary).toHaveText('共 5 题 · 20 分');
        await page.locator('label.ant-radio-button-wrapper').filter({ hasText: '完整试卷' }).click();
        await expect(page.getByRole('radio', { name: '完整试卷' })).toBeChecked();
        await page.getByRole('button', { name: '期末模拟' }).click();
        await expect(summary).toHaveText('共 10 题 · 100 分');
        await page.locator('#blueprint-short-count').fill('1');
        await expect(summary).toHaveText('共 9 题 · 80 分');
        await fits(page);

        await page.goto('/appeals');
        const search = page.getByRole('searchbox', { name: '搜索考试名称或复核理由' });
        await search.fill(f.exam.title);
        await search.press('Enter');
        const appeal =
          width === 390
            ? page.getByRole('list', { name: '成绩复核' }).getByRole('listitem')
            : page.locator('tr.ant-table-row');
        await expect(appeal).toHaveCount(1);
        await expect(appeal).toContainText(f.appeal.reason);
        await appeal.getByRole('button', { name: '处理复核' }).click();
        const modal = page.getByRole('dialog');
        await modal
          .locator('.ant-select-selector')
          .filter({ has: page.getByRole('combobox', { name: '复核结论' }) })
          .click();
        await page.locator('.ant-select-dropdown:visible').getByText('通过申请', { exact: true }).click();
        await modal.getByLabel('处理意见及原因').fill('已核对评分并通过本次复核申请。');
        await modal.getByRole('button', { name: /^确\s*定$/ }).click();
        await expect(modal).toBeHidden();
        await expect(appeal).toContainText('已通过');
        await capture('appeal-decision');
        await page
          .locator('.ant-select-selector')
          .filter({ has: page.getByRole('combobox', { name: '复核状态筛选' }) })
          .click();
        await page.locator('.ant-select-dropdown:visible').getByText('待处理', { exact: true }).click();
        const empty = page.locator('.ant-empty-description').filter({ hasText: /^暂无数据$/ });
        await expect(empty).toBeVisible();
        if (width === 390) {
          await expect(page.getByRole('table')).toHaveCount(0);
          const bounds = await empty.boundingBox();
          expect(bounds!.x).toBeGreaterThanOrEqual(0);
          expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
        }
        await fits(page);
        expect(errors).toEqual([]);
      } finally {
        await db.paper.delete({ where: { id: paper.id } });
        await db.questionVersion.deleteMany({ where: { questionId: question.id } });
        await db.question.delete({ where: { id: question.id } });
        await f.cleanup();
        await db.$disconnect();
      }
    });
  }
}
