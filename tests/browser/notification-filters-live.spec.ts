import { expect, test } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { hashPasswordAsync } from '../../apps/api/src/auth/password';

const loopback = (url?: string) =>
  !!url && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);
test.skip(
  process.env.NODE_ENV !== 'test' ||
    !loopback(process.env.WEB_BASE_URL) ||
    !loopback(process.env.TEST_BASE_URL) ||
    !loopback(process.env.DATABASE_URL) ||
    !/review/.test(new URL(process.env.DATABASE_URL || 'postgres://localhost/none').pathname),
  '真实通知已读验证使用本机隔离 review 数据库',
);
test.use({ actionTimeout: 10000, trace: 'off', screenshot: 'off', video: 'off' });

for (const [width, height, theme] of [
  [1440, 900, 'light'],
  [390, 844, 'dark'],
] as const) {
  test(`通知仅看未读、消息类型与铃铛计数同步 · ${width}px ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: theme });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const db = new PrismaClient();
    const username = 'notify-' + randomUUID(),
      password = randomUUID();
    let uid: string | undefined;
    try {
      const me = await db.user.create({
        data: {
          username,
          name: '通知筛选验收',
          passwordHash: await hashPasswordAsync(password),
          organizationId: 'org-demo',
          roles: { create: { roleId: 'STUDENT' } },
        },
      });
      uid = me.id;
      for (const [type, title, readAt] of [
        ['assignment', '作业需要提交', null],
        ['exam', '考试已安排', null],
        ['grade', '上周的成绩', new Date()],
      ] as const) {
        await db.notification.create({
          data: {
            organizationId: me.organizationId,
            userId: me.id,
            eventKey: randomUUID(),
            type,
            title,
            body: '通知范围验证',
            link: '/',
            readAt,
          },
        });
      }
      expect((await page.request.post('/api/auth/login', { data: { username, password } })).status()).toBe(
        201,
      );
      await page.goto('/notifications');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const badge = page.locator('.topbar .ant-badge-count');
      const card = (title: string) => page.locator('.notification').filter({ hasText: title });
      await expect(badge).toHaveAttribute('title', '2');
      await expect(card('上周的成绩')).toBeVisible();
      await page.getByText('仅看未读', { exact: true }).click();
      await expect(page.getByRole('radio', { name: '仅看未读' })).toBeChecked();
      await expect(card('上周的成绩')).toHaveCount(0);
      await page.getByRole('combobox', { name: '消息类型' }).press('ArrowDown');
      await page.locator('.ant-select-dropdown:visible').getByText('作业通知', { exact: true }).click();
      await expect(card('考试已安排')).toHaveCount(0);
      await card('作业需要提交').getByRole('button', { name: '标为已读', exact: true }).click();
      await expect(badge).toHaveAttribute('title', '1');
      await expect(page.getByText('当前筛选下没有未读通知')).toBeVisible();
      if (width === 1440) {
        // Hold the real POST response until the notification page has unmounted.
        const committed = Promise.withResolvers<void>();
        const release = Promise.withResolvers<void>();
        await page.route('**/api/notifications/read-all', async (route) => {
          const response = await route.fetch();
          committed.resolve();
          await release.promise;
          await route.fulfill({ response });
        });
        try {
          await page.getByRole('button', { name: '全部标为已读' }).click();
          await committed.promise;
          await page
            .getByRole('navigation', { name: '主导航' })
            .getByRole('link', { name: '我的笔记' })
            .click();
        } finally {
          release.resolve();
        }
        await expect(badge).toHaveCount(0);
        await page.goto('/notifications');
      } else {
        await page.getByRole('button', { name: '全部标为已读' }).click();
        await expect(badge).toHaveCount(0);
      }
      await expect(page.getByRole('button', { name: '全部标为已读' })).toBeDisabled();
      await page.reload();
      await expect(page.locator('.notification.read')).toHaveCount(3);
      await expect(page.getByRole('button', { name: '下一页' })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
      expect(errors).toEqual([]);
      expect(await db.notification.count({ where: { userId: me.id, readAt: null } })).toBe(0);
    } finally {
      if (uid) {
        // Login audit records retain the actor in this disposable database.
        await db.notification.deleteMany({ where: { userId: uid } });
        await db.session.deleteMany({ where: { userId: uid } });
      }
      await db.$disconnect();
    }
  });
}
