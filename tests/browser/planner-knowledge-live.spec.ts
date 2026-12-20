import { expect, test, type Page } from '@playwright/test';

const desktop = { width: 1440, height: 900 };
const phone = { width: 390, height: 844 };

async function login(page: Page) {
  const response = await page.request.post('/api/auth/login', {
    data: { username: 'student', password: process.env.DEV_SEED_PASSWORD },
  });
  expect(response.status()).toBe(201);
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`月历六周和图例同屏，自动视图跟随窗口、手动选择优先 · ${colorScheme}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await login(page);
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize(desktop);
    await page.goto('/planner');
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
    const month = page.getByRole('region', { name: '月历', exact: true });
    const agenda = page.getByRole('region', { name: '本月日程列表' });
    await expect(month.locator('.planner-day-cell')).toHaveCount(42);
    const legend = month.locator('.planner-legend');
    await expect(legend).toBeInViewport({ ratio: 1 });
    await expect(month.locator('.planner-day-cell').last()).toBeInViewport({ ratio: 1 });
    const bottom = await month.evaluate((e) => e.getBoundingClientRect().bottom);
    const dayPanel = page.getByRole('region', { name: '所选日期日程' });
    expect(await dayPanel.evaluate((e) => e.getBoundingClientRect().bottom)).toBeCloseTo(bottom, 0);

    await page.setViewportSize(phone);
    await expect(agenda).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(phone.width);
    await page.setViewportSize(desktop);
    await expect(month).toBeVisible();
    await page.getByText('日程', { exact: true }).click();
    await expect(agenda).toBeVisible();
    await page.setViewportSize(phone);
    await page.setViewportSize(desktop);
    await expect(agenda).toBeVisible();
    expect(errors).toEqual([]);
  });

  test(`知识点明细在手机显示完整指标，桌面恢复表格 · ${colorScheme}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await login(page);
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize(phone);
    await page.goto('/analytics');
    const report = await page.request.get('/api/analytics');
    expect(report.status()).toBe(200);
    const { knowledgePoints } = await report.json();
    expect(knowledgePoints.length).toBeGreaterThan(0);
    const panel = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: '知识点统计明细' }) })
      .last();
    const cards = panel.getByRole('listitem');
    await expect(cards).toHaveCount(Math.min(8, knowledgePoints.length));
    for (const [i, point] of knowledgePoints.slice(0, 8).entries()) {
      const card = cards.nth(i);
      await expect(card).toContainText(point.name);
      await expect(card).toContainText(point.accuracy + '%');
      await expect(card).toContainText(
        '完全答对 ' + point.correct + ' 次 · 已作答客观题 ' + point.total + ' 次',
      );
      await expect(card).toContainText(point.total < 3 ? '数据不足' : point.recommendation);
      expect(await card.evaluate((e) => e.getBoundingClientRect().right)).toBeLessThanOrEqual(phone.width);
    }
    await expect(panel.getByRole('table')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(phone.width);
    await page.setViewportSize(desktop);
    await expect(panel.getByRole('columnheader', { name: '已作答客观题' })).toBeVisible();
    await expect(panel.getByRole('list')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}
