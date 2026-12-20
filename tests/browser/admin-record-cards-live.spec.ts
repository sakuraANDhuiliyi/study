import { test, expect, type Page } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { hashPasswordAsync } from '../../apps/api/src/auth/password';

const database = new URL(process.env.DATABASE_URL || 'postgresql://localhost/none');
const isolated =
  process.env.NODE_ENV === 'test' &&
  /review/i.test(database.pathname) &&
  [database, new URL(process.env.WEB_BASE_URL || 'https://invalid.local')].every((u) =>
    ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname),
  );
test.skip(!isolated, '需要本机隔离的 PostgreSQL 和生产构建');

async function fits(page: Page, table: string) {
  const sizes = await page.locator(table).evaluate((el) => {
    const scroller = el.querySelector('.ant-table-content')!;
    const bounds = scroller.getBoundingClientRect();
    const cells = [...el.querySelectorAll('.ant-table-row > td,.ant-table-expanded-row pre')].filter(
      (cell) => cell.getClientRects().length,
    );
    return {
      page: document.documentElement.scrollWidth - innerWidth,
      scroller: scroller.scrollWidth - scroller.clientWidth,
      clipped: cells.filter((cell) => {
        const r = cell.getBoundingClientRect();
        return r.left < bounds.left || r.right > bounds.right || cell.scrollWidth > cell.clientWidth;
      }).length,
    };
  });
  expect(sizes).toEqual({ page: 0, scroller: 0, clipped: 0 });
}
for (const theme of ['light', 'dark'] as const) {
  test(`390px ${theme} 下用户卡片可批量启停，审计详情及长标识在卡片内换行`, async ({ page }) => {
    const db = new PrismaClient();
    const suffix = randomUUID().slice(0, 8);
    const username = 'mobile_' + suffix;
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: theme });
    const login = await page.request.post('/api/auth/login', {
      data: { username: 'admin', password: process.env.DEV_SEED_PASSWORD },
    });
    expect(login.status()).toBe(201);
    const { user } = await login.json();
    const member = await db.user.create({
      data: {
        username,
        organizationId: user.organizationId,
        name: '课程资料管理员助理',
        studentNo: '20261125' + suffix,
        roles: { create: { roleId: 'STUDENT' } },
        passwordHash: await hashPasswordAsync(randomUUID()),
      },
    });
    const event = await db.auditLog.create({
      data: {
        organizationId: user.organizationId,
        userId: user.id,
        action: 'note.standalone.update',
        resourceType: 'StandaloneNote',
        resourceId: 'member-' + suffix + 'x'.repeat(95),
        requestId: 'review-' + suffix + 'y'.repeat(70),
        details: { reason: '检查账号资料及审计详情自动换行', field: 'identification'.repeat(10) },
      },
    });
    const capture = async (name: string) => {
      if (process.env.UI_ROUND7_ARTIFACTS)
        await page.screenshot({
          path: join(process.env.UI_ROUND7_ARTIFACTS, name + '-390-' + theme + '.png'),
          animations: 'disabled',
        });
    };
    try {
      await page.goto('/admin/users');
      await expect(page.getByRole('checkbox', { name: '选择用户 admin', exact: true })).toBeDisabled();
      const field = page.getByPlaceholder('搜索姓名或账号');
      await field.fill(username);
      await field.press('Enter');
      const table = page.locator('.admin-users-table');
      const row = table.locator('tr.ant-table-row').filter({ hasText: username });
      await expect(table.locator('tr.ant-table-row')).toHaveCount(1);
      await expect(row.getByRole('button', { name: '编辑' })).toBeVisible();
      const all = table.getByRole('checkbox', { name: '选择本页用户' });
      await all.check();
      await expect(row.getByRole('checkbox')).toBeChecked();
      await fits(page, '.admin-users-table');
      await row.scrollIntoViewIfNeeded();
      await capture('user-selection');
      await page.getByRole('button', { name: '批量停用' }).click();
      await page.locator('.ant-popconfirm').getByRole('button').last().click();
      for (const active of [false, true]) {
        if (active) {
          await row.getByRole('checkbox').check();
          await page.getByRole('button', { name: '批量启用' }).click();
        }
        const dialog = page.getByRole('dialog', { name: '批量处理结果' });
        await expect(dialog.getByText('成功', { exact: true })).toBeVisible();
        await fits(page, '.ant-modal-confirm .admin-record-cards');
        expect((await db.user.findUniqueOrThrow({ where: { id: member.id } })).active).toBe(active);
        await dialog.getByRole('button').last().click();
        await expect(row.getByRole('checkbox')).not.toBeChecked();
      }
      await page.goto('/admin/audit');
      await page.getByLabel('追踪 ID', { exact: true }).fill(event.requestId!);
      await page.getByRole('button', { name: '应用审计筛选' }).click();
      const record = page.getByTestId('audit-row-' + event.id);
      await expect(record).toContainText(event.resourceId);
      const action = record.locator('.admin-audit-action .ant-tag');
      await expect(action).toHaveText(event.action);
      const layout = await action.evaluate((tag) => {
        const range = document.createRange();
        range.selectNodeContents(tag);
        const expander = tag.closest('tr')!.querySelector('.ant-table-row-expand-icon')!;
        return {
          lines: new Set([...range.getClientRects()].filter((rect) => rect.width > 0).map((r) => r.top)).size,
          gap: expander.getBoundingClientRect().left - tag.getBoundingClientRect().right,
        };
      });
      expect(layout.lines).toBe(1);
      expect(layout.gap).toBeGreaterThan(0);
      await expect(page.locator('.audit-table tr.ant-table-row')).toHaveCount(1);
      await record.locator('.ant-table-row-expand-icon').click();
      const details = page.locator('.audit-table pre');
      await expect(details).toContainText('检查账号资料及审计详情自动换行');
      await fits(page, '.audit-table');
      await record.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await capture('audit-expanded');
      await expect(page.getByRole('button', { name: '导出审计 CSV' })).toHaveCount(0);
      expect(errors).toEqual([]);
    } finally {
      await db.auditLog.deleteMany({ where: { id: event.id } });
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${member.id} FOR UPDATE`;
        await tx.notification.deleteMany({ where: { userId: member.id } });
        await tx.userRole.deleteMany({ where: { userId: member.id } });
        await tx.user.delete({ where: { id: member.id } });
      });
      await db.$disconnect();
    }
  });
}
