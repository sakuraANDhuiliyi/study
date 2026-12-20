import { expect, test, type Page } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';

function isolatedReview() {
  try {
    const db = new URL(process.env.DATABASE_URL!);
    const web = new URL((process.env.WEB_BASE_URL || process.env.TEST_BASE_URL)!);
    return (
      process.env.NODE_ENV !== 'production' &&
      /review|test/i.test(db.pathname) &&
      [db, web].every((url) => ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    );
  } catch {
    return false;
  }
}
test.skip(!isolatedReview(), '直播和论坛界面验证需要隔离的本地测试数据库及真实 HTTP 服务');

async function choose(page: Page, control: string, option: string) {
  const combobox = page.getByRole('combobox', { name: control, exact: true });
  await page.locator('.ant-select').filter({ has: combobox }).locator('.ant-select-selector').click();
  await expect(combobox).toHaveAttribute('aria-expanded', 'true');
  await page.locator('.ant-select-dropdown:visible').getByText(option, { exact: true }).click();
}

for (const width of [1440, 390])
  for (const theme of ['light', 'dark'] as const)
    test(`直播筛选、结束课堂和论坛排序、空态入口 · ${width}px ${theme}`, async ({ page }, info) => {
      test.setTimeout(90000);
      const db = new PrismaClient();
      const suffix = randomUUID().slice(0, 8);
      const title = '课程答疑 ' + suffix;
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      const org = 'org-demo';
      const authorId = 'u-student';
      const classroom = {
        organizationId: org,
        courseId: 'course-math',
        creatorId: 'u-teacher',
        scheduledAt: new Date(),
      };
      const zeroOverflow = async () =>
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
      const postIds = [randomUUID(), randomUUID()];
      try {
        const ended = await db.liveClass.create({
          data: { ...classroom, title, status: 'ENDED', endedAt: new Date(), roomName: randomUUID() },
        });
        await db.liveClass.create({
          data: { ...classroom, title: title + '（预约）', roomName: randomUUID() },
        });
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.emulateMedia({ colorScheme: theme });
        const login = await page.request.post('/api/auth/login', {
          data: { username: 'student', password: process.env.DEV_SEED_PASSWORD },
        });
        expect(login.status()).toBe(201);
        await page.goto('/live');
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await choose(page, '课程', '高等数学 · 从理解到应用');
        await choose(page, '直播状态', '未开始');
        await expect(page.getByRole('heading', { name: title + '（预约）', exact: true })).toBeVisible();
        await expect(page.getByRole('heading', { name: title, exact: true })).toHaveCount(0);
        await choose(page, '直播状态', '已结束');
        const card = page
          .locator('.live-class-grid .panel')
          .filter({ has: page.getByRole('heading', { name: title, exact: true }) });
        await expect(card.getByText('直播已结束 · 回放暂未开放')).toBeVisible();
        await zeroOverflow();
        await card.getByRole('link', { name: '查看课堂' }).click();
        await expect(page).toHaveURL(new RegExp('/live/' + ended.id + '$'));
        await expect(page.getByRole('heading', { name: '本场课堂已结束' })).toBeVisible();
        const room = await (await page.request.get('/api/live/classes/' + ended.id)).json();
        const join = page.getByRole('button', { name: '进入课堂', exact: true });
        if (room.provider.available) await expect(join).toBeDisabled();
        else await expect(join).toHaveCount(0);
        await expect(page.getByText('直播已结束 · 回放暂未开放')).toBeVisible();
        if (width === 1440) {
          await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeInViewport({
            ratio: 1,
          });
          const bottom = (selector: string) =>
            page.locator(selector).evaluate((el) => el.getBoundingClientRect().bottom);
          expect(
            Math.abs((await bottom('.live-stage')) - (await bottom('.live-chat-panel'))),
          ).toBeLessThanOrEqual(1);
        }
        await zeroOverflow();
        await page.screenshot({ path: info.outputPath('ended-classroom.png'), animations: 'disabled' });

        const status = await (await page.request.get('/api/algorithm-forum/status')).json();
        const used = await db.algorithmForumPost.findMany({
          where: { scope: 'organization', organizationId: org, deletedAt: null },
          distinct: ['problemId'],
          select: { problemId: true },
        });
        const slot = (width === 390 ? 2 : 0) + (theme === 'dark' ? 1 : 0);
        const problem = status.problems.find(
          (p: { id: string }, index: number) =>
            index % 4 === slot && !used.some((post) => post.problemId === p.id),
        );
        expect(problem).toBeTruthy();
        const feed = '/algorithms/forum?scope=organization&problemId=' + encodeURIComponent(problem.id);
        await page.goto(feed);
        await page.getByRole('button', { name: '发表第一篇讨论', exact: true }).click();
        const dialog = page.getByRole('dialog', { name: '发表算法讨论' });
        await expect(dialog.getByRole('combobox', { name: '关联算法题目' })).toBeDisabled();
        await dialog.getByRole('button', { name: '取消', exact: true }).click();
        await expect(page.getByRole('link', { name: '前往算法练习' })).toHaveAttribute('href', '/algorithms');
        const post = {
          organizationId: org,
          authorId,
          problemId: problem.id,
          scope: 'organization',
          body: '思路讨论',
        };
        const newer = '边界条件 ' + suffix;
        const popular = '复杂度分析 ' + suffix;
        await db.algorithmForumPost.createMany({
          data: [
            { ...post, id: postIds[0], title: newer },
            {
              ...post,
              id: postIds[1],
              title: popular,
              solved: true,
              createdAt: new Date('2025-01-01T00:00:00Z'),
            },
          ],
        });
        await db.algorithmForumReply.create({
          data: { postId: postIds[1], organizationId: org, authorId, body: '另一种解法' },
        });
        await page.reload();
        const topics = page.locator('.forum-post-list h3');
        await expect(topics.first()).toHaveText(newer);
        await choose(page, '讨论排序', '最多回复');
        await expect(topics.first()).toHaveText(popular);
        await choose(page, '解决状态', '已解决');
        await expect(topics).toHaveCount(1);
        await expect(topics).toHaveText(popular);
        await choose(page, '解决状态', '待解决');
        await expect(topics).toHaveText(newer);
        await zeroOverflow();
        await page.screenshot({ path: info.outputPath('forum-filtered.png'), animations: 'disabled' });
        expect(errors).toEqual([]);
      } finally {
        try {
          await db.algorithmForumReply.deleteMany({ where: { postId: { in: postIds } } });
          await db.algorithmForumPost.deleteMany({ where: { id: { in: postIds } } });
          await db.liveClass.deleteMany({ where: { ...classroom, title: { startsWith: title } } });
        } finally {
          await db.$disconnect();
        }
      }
    });
