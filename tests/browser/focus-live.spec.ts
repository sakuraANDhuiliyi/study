import { expect, test, type Page } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { randomBytes, randomUUID } from 'node:crypto';
import { hashPasswordAsync } from '../../apps/api/src/auth/password';

const web = process.env.WEB_BASE_URL || 'http://localhost:5173';
const api = process.env.TEST_BASE_URL || process.env.TEST_API_URL;
const dbUrl = new URL(process.env.DATABASE_URL || 'postgresql://localhost/none');
const loopback = (host: string) => ['localhost', '127.0.0.1', '[::1]'].includes(host);
test.skip(
  process.env.NODE_ENV === 'production' ||
    !api ||
    !loopback(new URL(api).hostname) ||
    !loopback(new URL(web).hostname) ||
    !loopback(dbUrl.hostname) ||
    !/review/i.test(dbUrl.pathname),
  '需要本机隔离 PostgreSQL review 数据库和真实服务',
);
test.use({ screenshot: 'off', trace: 'off', video: 'off', actionTimeout: 10000 });

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
async function choose(page: Page, label: string, value: string) {
  const control = page.getByRole('combobox', { name: label, exact: true });
  const face = page.locator('.ant-select').filter({ has: control });
  await face.scrollIntoViewIfNeeded();
  const touch = page.viewportSize()?.width === 390;
  if (touch) await face.tap();
  else await control.press('ArrowDown');
  await expect(control).toHaveAttribute('aria-expanded', 'true');
  const option = page
    .locator('.ant-select-dropdown:visible .ant-select-item-option')
    .getByText(value, { exact: true });
  if (touch) await option.tap();
  else await option.click();
}
async function navigateByCommand(page: Page, path: string) {
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox').fill(path);
  await dialog.getByRole('option').filter({ hasText: path }).first().click();
  await expect(page).toHaveURL(new RegExp(path + '$'));
}
async function verifyLayout(page: Page) {
  const result = await page.evaluate(() => {
    const pill = document.querySelector('.topbar .focus-pill')?.getBoundingClientRect();
    const command = document.querySelector('.topbar .command-trigger')?.getBoundingClientRect();
    return {
      overflow: document.documentElement.scrollWidth - innerWidth,
      overlap: !!(pill && command && pill.right > command.left + 1),
    };
  });
  expect(result).toEqual({ overflow: 0, overlap: false });
}

for (const personal of [false, true]) {
  test.describe(() => {
    test.use({ hasTouch: personal });
    test(
      personal
        ? '个人学生在手机深色模式跨页自然结束计时，保存复盘并删除'
        : '机构学生在桌面浅色模式暂停、跨页刷新并继续，真实保存、筛选和删除',
      async ({ page }) => {
        test.setTimeout(90000);
        const db = new PrismaClient();
        const marker = '专注计时回归-' + randomUUID().slice(0, 8);
        let username = 'student',
          password = process.env.DEV_SEED_PASSWORD!;
        let personalOrg = '',
          personalUser = '';
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        page.on('console', (entry) => {
          if (entry.type() === 'error') errors.push(entry.text());
        });
        try {
          if (personal) {
            username = 'focus' + randomUUID().replaceAll('-', '').slice(0, 12);
            password = randomBytes(20).toString('hex') + 'Aa2!';
            const org = await db.organization.create({ data: { name: marker, kind: 'PERSONAL' } });
            personalOrg = org.id;
            const user = await db.user.create({
              data: {
                username,
                name: '专注空间验收',
                passwordHash: await hashPasswordAsync(password),
                accountMode: 'PERSONAL',
                organizationId: org.id,
                personalOrganizationId: org.id,
                roles: { create: { roleId: 'STUDENT' } },
              },
            });
            personalUser = user.id;
          }
          await page.setViewportSize(personal ? { width: 390, height: 844 } : { width: 1440, height: 900 });
          await page.emulateMedia({ colorScheme: personal ? 'dark' : 'light' });
          const auth = await page.request.post(web + '/api/auth/login', {
            headers: { Origin: web },
            data: { username, password },
          });
          expect(auth.ok()).toBe(true);
          const summary = async () => {
            const r = await page.request.get(web + '/api/focus/summary');
            expect(r.ok()).toBe(true);
            return r.json();
          };
          const before = await summary();
          // Anchor the browser clock in the recent past so authentic server time bounds are respected.
          const anchor = Date.now() - 180000;
          if (personal) await page.clock.setFixedTime(new Date(anchor));
          await page.goto('/focus');
          await expect(page.getByRole('heading', { level: 1, name: '专注空间' })).toBeVisible();
          await expect(page.locator('html')).toHaveAttribute('data-theme', personal ? 'dark' : 'light');
          await verifyLayout(page);
          await button(page, '开始计时').click();
          await expect(page.getByRole('alert').filter({ hasText: '请填写专注主题' })).toBeVisible();
          await page.getByLabel('专注主题', { exact: true }).fill(marker);
          await choose(page, '学习分类', '算法练习');
          if (personal) {
            await page.getByText('自定义', { exact: true }).click();
            await page.getByRole('spinbutton', { name: '自定义时长（分钟）' }).fill('1');
          }
          await button(page, '开始计时').click();
          const pill = page.getByRole('link', { name: /返回专注空间/ });
          await expect(pill).toBeVisible();
          await verifyLayout(page);
          if (!personal) {
            await expect(button(page, '完成并记录')).toBeEnabled();
            await button(page, '暂停').click();
            const frozen = await pill.innerText();
            await navigateByCommand(page, '/notes');
            await page.reload();
            await expect(pill).toHaveText(frozen);
            await expect(pill).toHaveAccessibleName(/已暂停/);
            await pill.click();
            await button(page, '继续').click();
            await expect(pill).toHaveAccessibleName(/计时中/);
            await button(page, '完成并记录').click();
          } else {
            await navigateByCommand(page, '/algorithms');
            await verifyLayout(page);
            await page.clock.setFixedTime(new Date(anchor + 65000));
            await expect(pill).toHaveText('待记录');
            await pill.click();
            await expect(page.getByRole('timer', { name: '本次有效时长' })).toHaveText('01:00');
          }
          await page.getByRole('textbox', { name: '专注复盘（可选）' }).fill('复核空数组的边界情况');
          const saved = page.waitForResponse(
            (r) => r.url().endsWith('/api/focus/sessions') && r.request().method() === 'POST',
          );
          await button(page, '保存专注记录').click();
          expect((await saved).ok()).toBe(true);
          await expect(pill).toHaveCount(0);
          const history = page.getByRole('region', { name: '专注历史' });
          const record = history.getByRole('listitem').filter({ hasText: marker });
          await expect(record).toContainText('复核空数组的边界情况');
          await expect(record).toContainText('已完成');
          const after = await summary();
          expect(after.completedCount).toBe(before.completedCount + 1);
          if (personal)
            expect(after.days.reduce((sum: number, d: { seconds: number }) => sum + d.seconds, 0)).toBe(60);
          for (const theme of ['dark', 'light'] as const) {
            await page.emulateMedia({ colorScheme: theme });
            await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
            await expect(
              page.getByRole('list', { name: '近 7 天专注时长分布' }).getByRole('listitem'),
            ).toHaveCount(7);
            await verifyLayout(page);
            await page.screenshot({
              path: test.info().outputPath('focus-' + (personal ? '390' : '1440') + '-' + theme + '.png'),
              animations: 'disabled',
            });
          }
          await page.reload();
          await expect(record).toBeVisible();
          await choose(page, '按状态筛选专注记录', '已放弃');
          await expect(record).toHaveCount(0);
          await choose(page, '按状态筛选专注记录', '已完成');
          await choose(page, '按分类筛选专注记录', '算法练习');
          await expect(record).toBeVisible();
          await record.getByRole('button', { name: '删除记录：' + marker }).click();
          await button(page, '确认删除').click();
          await expect(record).toHaveCount(0);
          expect((await summary()).completedCount).toBe(before.completedCount);
          await verifyLayout(page);
          if (personal) {
            await page.getByText('短休息', { exact: true }).click();
            await page.getByLabel('专注主题', { exact: true }).fill(marker);
            await button(page, '开始计时').click();
            await page.clock.setFixedTime(new Date(anchor + 68000));
            await button(page, '放弃重置').click();
            await button(page, '确认放弃').click();
            await expect(pill).toHaveCount(0);
            await choose(page, '按分类筛选专注记录', '全部分类');
            await choose(page, '按状态筛选专注记录', '已放弃');
            await expect(record).toContainText('短休息');
            expect((await summary()).completedCount).toBe(before.completedCount);
            await record.getByRole('button', { name: '删除记录：' + marker }).click();
            await button(page, '确认删除').click();
            await expect(record).toHaveCount(0);
          }
          if (!personal) {
            await page.getByLabel('专注主题', { exact: true }).fill(marker + '私有草稿');
            await button(page, '开始计时').click();
            await expect(pill).toBeVisible();
            const signIn = (account: string) =>
              page.request.post(web + '/api/auth/login', {
                headers: { Origin: web },
                data: { username: account, password: process.env.DEV_SEED_PASSWORD },
              });
            expect((await signIn('student2')).ok()).toBe(true);
            await page.goto('/focus');
            await expect(button(page, '开始计时')).toBeVisible();
            await expect(pill).toHaveCount(0);
            await expect(page.getByText(marker + '私有草稿', { exact: true })).toHaveCount(0);
            expect((await signIn('teacher')).ok()).toBe(true);
            await page.goto('/focus');
            await expect(page.getByText('当前工作身份没有此功能权限，请切换已获授权的身份。')).toBeVisible();
            await expect(pill).toHaveCount(0);
          }
          expect(errors).toEqual([]);
        } finally {
          try {
            await db.focusSession.deleteMany({ where: { title: marker } });
            if (personalUser) {
              await db.session.deleteMany({ where: { userId: personalUser } });
              await db.auditLog.deleteMany({ where: { organizationId: personalOrg } });
              await db.userRole.deleteMany({ where: { userId: personalUser } });
              await db.user.delete({ where: { id: personalUser } });
            }
            if (personalOrg) await db.organization.delete({ where: { id: personalOrg } });
          } finally {
            await db.$disconnect();
          }
        }
      },
    );
  });
}
