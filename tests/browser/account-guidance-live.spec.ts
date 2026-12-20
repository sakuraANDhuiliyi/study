import { expect, test } from '@playwright/test';

const isolated =
  process.env.NODE_ENV === 'test' &&
  /review/i.test(new URL(process.env.DATABASE_URL || 'postgresql://localhost/none').pathname);
test.skip(!isolated || !process.env.WEB_BASE_URL, '需要生产构建与隔离测试库');
for (const width of [1440, 390]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`${width}px ${colorScheme} 个人权限与机构快捷入口来自当前学生授权`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.emulateMedia({ colorScheme });
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      const response = await page.request.post('/api/auth/login', {
        data: { username: 'student', password: process.env.DEV_SEED_PASSWORD },
      });
      expect(response.status()).toBe(201);
      const { user } = await response.json();
      expect(Object.keys(user.permissionNames).sort()).toEqual([...user.permissions].sort());
      await page.goto('/profile');
      await page.getByRole('tab', { name: '我的权限' }).click();
      const list = page.locator('.account-permission-groups');
      await expect(list.getByRole('heading', { name: '课程与学习' })).toBeVisible();
      for (const key of user.permissions) {
        const row = list.getByRole('listitem').filter({ has: page.getByText(key, { exact: true }) });
        await expect(row.getByText(user.permissionNames[key], { exact: true })).toBeVisible();
      }
      await expect(list.getByRole('listitem')).toHaveCount(user.permissions.length);
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
      await page.goto('/organization');
      const links = page.getByRole('navigation', { name: '机构学习快捷入口' });
      await expect(links.getByRole('link')).toHaveCount(3);
      await expect(links.getByRole('link', { name: /专业学习中心/ })).toHaveAttribute('href', '/academics');
      await expect(links.getByRole('link', { name: /学习分析/ })).toHaveAttribute('href', '/analytics');
      await expect(page.getByText('通过邀请码申请加入')).toHaveCount(0);
      await expect(page.getByRole('button', { name: '返回个人学习空间' })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
      await links.getByRole('link', { name: /我的课程/ }).click();
      await expect(page).toHaveURL(/\/courses$/);
      expect(errors).toEqual([]);
    });
  }
}
