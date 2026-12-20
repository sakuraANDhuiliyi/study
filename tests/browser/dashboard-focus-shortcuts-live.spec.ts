import { expect, test, type Page } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { hashPasswordAsync } from '../../apps/api/src/auth/password';
import { minuteLabel } from '../../apps/web/src/components/focus/timer';

const base = process.env.WEB_BASE_URL;
const dbUrl = new URL(process.env.DATABASE_URL || 'postgresql://localhost/none');
const loopback = (host: string) => ['localhost', '127.0.0.1', '[::1]'].includes(host);
test.skip(
  !base ||
    !loopback(new URL(base).hostname) ||
    !loopback(dbUrl.hostname) ||
    !/review/i.test(dbUrl.pathname) ||
    process.env.NODE_ENV !== 'test',
  '需要本机生产构建、真实 API 和隔离 review 数据库',
);
test.use({ actionTimeout: 12000 });

async function capture(page: Page, name: string) {
  if (process.env.UI_ROUND7_ARTIFACTS)
    await page.screenshot({
      path: join(process.env.UI_ROUND7_ARTIFACTS, name + '.png'),
      animations: 'disabled',
    });
}
for (const width of [390, 1440]) {
  for (const theme of ['light', 'dark'] as const) {
    const personal = (width === 390) === (theme === 'light');
    test(`今日专注与快捷键指南 · ${personal ? '个人' : '机构'}学生 · ${width}px ${theme}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.emulateMedia({ colorScheme: theme });
      const db = new PrismaClient();
      const suffix = randomBytes(5).toString('hex');
      const password = randomBytes(18).toString('hex') + 'Aa2!';
      let orgId = '',
        userId = '';
      const faults: string[] = [];
      page.on('pageerror', (e) => faults.push(e.message));
      page.on('console', (e) => {
        if (e.type() === 'error') faults.push(e.text());
      });
      try {
        const org = await db.organization.create({
          data: { name: '专注工作台验收 ' + suffix, kind: personal ? 'PERSONAL' : 'INSTITUTION' },
        });
        orgId = org.id;
        const user = await db.user.create({
          data: {
            name: '专注联动同学',
            username: 'today_' + suffix,
            passwordHash: await hashPasswordAsync(password),
            organizationId: org.id,
            accountMode: personal ? 'PERSONAL' : 'ORGANIZATION',
            personalOrganizationId: personal ? org.id : null,
            roles: { create: { roleId: 'STUDENT' } },
          },
        });
        userId = user.id;
        const login = await page.request.post('/api/auth/login', {
          data: { username: user.username, password },
          headers: { Origin: base! },
        });
        expect(login.status()).toBe(201);
        const endedAt = Date.now() - 5000;
        const seed = await page.request.post('/api/focus/sessions', {
          headers: { Origin: base!, 'x-csrf-token': (await login.json()).csrfToken },
          data: {
            title: '验收前的学习',
            category: '课程学习',
            mode: 'FOCUS',
            plannedMinutes: 25,
            actualSeconds: 120,
            status: 'COMPLETED',
            startedAt: new Date(endedAt - 120000).toISOString(),
            endedAt: new Date(endedAt).toISOString(),
          },
        });
        expect(seed.status()).toBe(201);
        const stats = async () => {
          const response = await page.request.get('/api/focus/summary');
          expect(response.status()).toBe(200);
          return response.json();
        };
        const current = await stats();
        expect(current.completedCount).toBe(1);
        await page.goto('/');
        const card = page.getByRole('region', { name: '今日专注', exact: true });
        await expect(card.getByRole('heading', { name: '今日专注' })).toBeVisible();
        const values = card.locator('dd');
        await expect(values).toHaveText([
          minuteLabel(current.todaySeconds, current.todayMinutes) + '分钟',
          current.streakDays + '天',
          current.completedCount + '次',
        ]);
        await card.scrollIntoViewIfNeeded();
        await capture(page, 'focus-card-' + width + '-' + theme);
        await card.getByRole('button', { name: '开始 25 分钟番茄' }).click();
        await expect(page).toHaveURL(/\/focus$/);
        const pill = page.getByRole('link', { name: /返回专注空间/ });
        await expect(pill).toContainText(/24:\d{2}/);
        await page.getByRole('button', { name: '暂停', exact: true }).click();
        const paused = await pill.innerText();
        await page.goto('/');
        await expect(card).toContainText('已暂停');
        await expect(card).toContainText(paused);
        await expect(card.getByRole('button', { name: '开始 25 分钟番茄' })).toHaveCount(0);
        await card.getByRole('link', { name: '返回专注', exact: true }).click();
        await page.getByRole('button', { name: '完成并记录' }).click();
        const reflection = page.getByRole('textbox', { name: '专注复盘（可选）' });
        await reflection.focus();
        await page.keyboard.press('Shift+/');
        const guide = page.getByRole('dialog', { name: '快捷键指南' });
        await expect(guide).toHaveCount(0);
        await reflection.fill('专注联动 ' + suffix);
        await page.getByRole('button', { name: '保存专注记录' }).click();
        await expect(pill).toHaveCount(0);
        await page.goto('/');
        await expect(values.last()).toHaveText('2次');
        expect(
          await db.focusSession.count({
            where: { userId, organizationId: orgId, reflection: '专注联动 ' + suffix },
          }),
        ).toBe(1);
        await page.locator('main').focus();
        await page.keyboard.press('Shift+/');
        await expect(guide).toBeVisible();
        await expect(guide.getByRole('heading', { name: '算法编辑器' })).toBeVisible();
        await expect(guide.getByRole('heading', { name: 'SQL 实验台' })).toBeVisible();
        await expect(guide).toContainText('Ctrl / ⌘ + Shift + Enter');
        expect(await guide.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
        // Portal insertion precedes rc-motion's first painted frame. Capture only
        // once the content reaches its final size and the title receives hit tests.
        await expect
          .poll(() =>
            guide.evaluate((modal) => {
              const title = modal.querySelector('.ant-modal-title');
              if (
                !title ||
                modal.getAnimations({ subtree: true }).some((animation) => animation.playState === 'running')
              )
                return false;
              const bounds = title.getBoundingClientRect();
              const hit = document.elementFromPoint(bounds.left + 6, bounds.top + bounds.height / 2);
              return (
                !/-(?:appear|enter)(?:-|\s|$)/.test(modal.className) &&
                getComputedStyle(modal).opacity === '1' &&
                Math.abs(modal.getBoundingClientRect().width - (modal as HTMLElement).offsetWidth) < 1 &&
                !!hit &&
                title.contains(hit)
              );
            }),
          )
          .toBe(true);
        await capture(page, 'shortcut-guide-' + width + '-' + theme);
        await page.keyboard.press('Escape');
        await expect(guide).toBeHidden();

        await page.keyboard.press('Control+k');
        const search = page.getByRole('dialog', { name: '快捷搜索' }).getByRole('combobox');
        await search.fill('快捷键指南');
        await expect(page.getByRole('option', { name: '查看快捷键指南' })).toHaveAttribute(
          'aria-selected',
          'true',
        );
        await search.press('Enter');
        await expect(guide).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(guide).toBeHidden();
        const account = page.getByRole('button', { name: '专注联动同学的账号菜单' });
        await account.press('Enter');
        await page.getByRole('menuitem', { name: '快捷键指南' }).click();
        await page.keyboard.press('Escape');
        await expect(guide).toBeHidden();
        await expect(account).toBeFocused();
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        expect(faults).toEqual([]);
      } finally {
        if (userId) {
          await db.focusSession.deleteMany({ where: { userId } });
          await db.session.deleteMany({ where: { userId } });
          await db.auditLog.deleteMany({ where: { organizationId: orgId } });
          await db.userRole.deleteMany({ where: { userId } });
          await db.user.delete({ where: { id: userId } });
        }
        if (orgId) await db.organization.delete({ where: { id: orgId } });
        await db.$disconnect();
      }
    });
  }
}

test('登录页键入问号保留表单输入，指南首按 Esc 可关闭', async ({ page }) => {
  await page.goto('/login');
  const username = page.getByLabel('账号', { exact: true });
  await username.press('?');
  await expect(username).toHaveValue('?');
  const dialog = page.getByRole('dialog', { name: '快捷键指南' });
  await expect(dialog).toHaveCount(0);
  await username.blur();
  await page.keyboard.press('Shift+/');
  await expect(dialog.getByRole('heading', { name: '登录与注册' })).toBeVisible();
  await expect(dialog).not.toContainText('算法编辑器');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('专注统计服务暂不可用时工作台的课程、行动清单和计时入口仍可用，重试恢复真实数据', async ({ page }) => {
  const login = await page.request.post('/api/auth/login', {
    data: { username: 'student', password: process.env.DEV_SEED_PASSWORD },
    headers: { Origin: base! },
  });
  expect(login.status()).toBe(201);
  const faults: string[] = [];
  page.on('pageerror', (error) => faults.push(error.message));
  await page.route(
    '**/api/focus/summary',
    (route) =>
      route.fulfill({
        status: 503,
        json: { message: '统计临时不可用' },
      }),
    { times: 1 },
  );
  await page.goto('/');
  const card = page.getByRole('region', { name: '今日专注', exact: true });
  await expect(card.getByRole('status')).toHaveText('专注统计暂时无法加载');
  await expect(page.getByRole('region', { name: '学生学习概览' })).toBeVisible();
  await expect(page.getByRole('region', { name: '我的学习行动清单' })).toBeVisible();
  await expect(card.getByRole('button', { name: '开始 25 分钟番茄' })).toBeEnabled();
  const recovered = page.waitForResponse(
    (response) => response.url().endsWith('/api/focus/summary') && response.ok(),
  );
  await card.getByRole('button', { name: '重试' }).click();
  const actual = await (await recovered).json();
  await expect(card.locator('dd').last()).toHaveText(actual.completedCount + '次');
  expect(faults).toEqual([]);
});
