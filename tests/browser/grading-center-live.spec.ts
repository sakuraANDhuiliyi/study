import { test, expect } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { gradingFixture, localGradingReview } from '../helpers/grading-fixture';

test.skip(!localGradingReview(), '批阅工作流验证需要隔离 PostgreSQL 及真实 HTTP 服务');
test.use({ trace: 'off', video: 'off', screenshot: 'off' });

for (const width of [1440, 390]) {
  test(`教师批阅工作台、课程队列、三种直达与学生拦截 · ${width}px`, async ({ page }, info) => {
    test.setTimeout(100000);
    const db = new PrismaClient();
    const f = await gradingFixture(db);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text());
    });
    try {
      const courseTitle = f.c.title + ' · 软件工程综合实践与跨学科项目设计专题';
      await db.course.update({ where: { id: f.c.id }, data: { title: courseTitle } });
      await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
      const login = async (username: string) =>
        expect(
          (
            await page.request.post('/api/auth/login', {
              data: { username, password: process.env.DEV_SEED_PASSWORD },
            })
          ).status(),
        ).toBe(201);
      await login('teacher');
      await page.goto('/');
      await expect(page.getByRole('heading', { name: '教学待办', exact: true })).toBeVisible();
      await page.getByRole('link', { name: '进入批阅中心', exact: true }).click();
      await expect(page.getByRole('heading', { name: '批阅中心', exact: true })).toBeVisible();
      const course = page.getByRole('combobox', { name: '课程', exact: true });
      await course.click();
      await course.fill(courseTitle);
      await page.locator('.ant-select-dropdown:visible').getByText(courseTitle, { exact: true }).click();
      const all = page.getByRole('button', { name: /合计待办/ });
      await expect(all).toContainText('3');
      const visible =
        width === 1440 ? page.locator('.grading-table tr.ant-table-row') : page.locator('.grading-cards li');
      await expect(visible).toHaveCount(3);
      for (const mode of ['dark', 'light'] as const) {
        await page.evaluate((mode) => {
          window.zhixueTheme.setPreference(mode);
        }, mode);
        await expect(page.locator('html')).toHaveAttribute('data-theme', mode);
        await expect(all).toHaveAttribute('aria-pressed', 'true');
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
        if (width === 390) {
          const filters = page.getByRole('group', { name: '批阅队列筛选' });
          const bounds = await filters.evaluate((card) => {
            const rect = card.getBoundingClientRect();
            const css = getComputedStyle(card);
            return {
              contentLeft: rect.left + parseFloat(css.borderLeftWidth) + parseFloat(css.paddingLeft),
              contentRight: rect.right - parseFloat(css.borderRightWidth) - parseFloat(css.paddingRight),
              maxRight: Math.min(rect.right, document.documentElement.clientWidth),
              controls: Array.from(card.querySelectorAll('.ant-select'), (select) => {
                const { left, right, top, bottom } = select.getBoundingClientRect();
                return { left, right, top, bottom };
              }),
            };
          });
          expect(bounds.controls).toHaveLength(2);
          for (const control of bounds.controls) {
            expect(control.right).toBeLessThanOrEqual(bounds.maxRight);
            expect(control.left).toBeCloseTo(bounds.contentLeft, 1);
            expect(control.right).toBeCloseTo(bounds.contentRight, 1);
          }
          expect(bounds.controls[1].top).toBeGreaterThanOrEqual(bounds.controls[0].bottom);
        }
        await page.screenshot({ path: info.outputPath('grading-' + mode + '.png'), animations: 'disabled' });
      }
      await page.getByRole('button', { name: /待批作业/ }).click();
      await expect(visible).toHaveCount(1);
      await expect(visible).toContainText(f.work.title);
      await expect(visible).toContainText('迟交');
      await visible.getByRole('link', { name: '去批阅' }).click();
      await expect(page.getByRole('dialog', { name: /批改作业/ })).toBeVisible();
      // A real grade removes this row from both the filtered list and the dashboard.
      await page.getByRole('dialog').getByRole('button', { name: '保存批改', exact: true }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await page.goBack();
      await expect(page.getByRole('button', { name: /待批作业/ })).toContainText('0');
      await page.getByRole('button', { name: /待阅考试/ }).click();
      await visible.getByRole('link', { name: '去批阅' }).click();
      await expect(page).toHaveURL(new RegExp('/grading/exam/' + f.attempt.id + '$'));
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.goBack();
      await page.getByRole('button', { name: /待审复核/ }).click();
      await visible.getByRole('link', { name: '去处理' }).click();
      await expect(page.getByRole('dialog', { name: '处理成绩复核' })).toBeVisible();
      await login('student');
      await page.goto('/grading');
      await expect(
        page.getByText('当前工作身份没有此功能权限，请切换已获授权的身份。', { exact: true }),
      ).toBeVisible();
      await expect(page.getByRole('heading', { name: '批阅中心', exact: true })).toHaveCount(0);
      expect(errors).toEqual([]);
    } finally {
      try {
        await f.cleanup();
      } finally {
        await db.$disconnect();
      }
    }
  });
}
