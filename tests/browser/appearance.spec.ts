import { expect, test, type Page } from '@playwright/test';

test.use({ actionTimeout: 6000 });

const modeButton = (page: Page) => page.getByRole('button', { name: /^切换主题，当前/ });
async function choose(page: Page, label: '浅色' | '深色' | '跟随系统') {
  await modeButton(page).click();
  await page.getByRole('menuitemradio', { name: label, exact: true }).click();
}
async function checkMode(page: Page, mode: 'light' | 'dark') {
  await expect(page.locator('html')).toHaveAttribute('data-theme', mode);
  await expect(page.locator('html')).toHaveCSS('color-scheme', mode);
}

async function checkFilterSelects(page: Page, mode: 'light' | 'dark') {
  const dark = mode === 'dark';
  const fields = page.locator(
    ':is(.grading-filters, .focus-fields, .focus-history-filters, .notification-filters) .ant-select-selector',
  );
  await expect(fields.first()).toBeVisible();
  await page.mouse.move(0, 0);
  for (const field of await fields.all()) {
    await expect(field).toHaveCSS('background-color', dark ? 'rgb(25, 33, 49)' : 'rgb(255, 255, 255)');
    await expect(field).toHaveCSS('border-top-color', dark ? 'rgb(71, 85, 107)' : 'rgb(133, 146, 166)');
    const placeholder = field.locator('.ant-select-selection-placeholder');
    if (await placeholder.count()) {
      await expect(placeholder).toHaveCSS('color', dark ? 'rgb(163, 177, 197)' : 'rgb(100, 116, 139)');
    } else {
      await expect(field.locator('.ant-select-selection-item')).toHaveCSS(
        'color',
        dark ? 'rgb(237, 242, 250)' : 'rgb(15, 23, 42)',
      );
    }
  }
}

test('入口模块仍在下载时已应用保存的主题，同源初始化脚本符合生产 CSP', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => localStorage.setItem('zhixue.theme', 'dark'));
  let resume!: () => void;
  const paused = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await page.route(
    (url) => /^\/(?:assets\/index-[^/]+\.js|src\/main\.tsx)$/.test(url.pathname),
    async (route) => {
      await paused;
      await route.continue();
    },
  );
  try {
    const response = await page.goto('/login', { waitUntil: 'commit' });
    await checkMode(page, 'dark');
    await expect(page.locator('#root')).toBeEmpty();
    const headScript = page.locator('head script[src="/theme-init.js"]');
    await expect(headScript).toHaveCount(1);
    expect(
      await headScript.evaluate(
        (element) => !element.hasAttribute('defer') && !element.hasAttribute('async'),
      ),
    ).toBe(true);
    if (await page.locator('script[type="module"][src^="/assets/"]').count())
      expect(response?.headers()['content-security-policy']).toMatch(/(?:^|;\s*)script-src 'self'(?:;|$)/);
  } finally {
    resume();
  }
  await expect(modeButton(page)).toHaveAccessibleName('切换主题，当前深色');
});

test('访客键盘选主题、刷新恢复、跨标签页同步以及跟随系统', async ({ page, context }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/login');
  await expect(modeButton(page)).toHaveAccessibleName('切换主题，当前跟随系统（浅色）');
  await modeButton(page).focus();
  await page.keyboard.press('Enter');
  const dark = page.getByRole('menuitemradio', { name: '深色' });
  await expect(page.getByRole('menuitemradio', { name: '跟随系统' })).toHaveAttribute('aria-checked', 'true');
  await dark.focus();
  await dark.press('Enter');
  await checkMode(page, 'dark');
  await page.reload();
  await checkMode(page, 'dark');
  const other = await context.newPage();
  try {
    await other.emulateMedia({ colorScheme: 'light' });
    await other.goto('/login');
    await checkMode(other, 'dark');
    await choose(page, '跟随系统');
    await checkMode(other, 'light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await checkMode(page, 'dark');
    await expect(modeButton(page)).toHaveAccessibleName('切换主题，当前跟随系统（深色）');
  } finally {
    await other.close();
  }
});

for (const role of ['student', 'teacher', 'admin'] as const) {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ]) {
    test(`${role} 在 ${width}px 的两种配色与授权工作区兼容`, async ({ page }) => {
      test.setTimeout(90000);
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: 'light' });
      const login = await page.request.post('/api/auth/login', {
        data: { username: role, password: process.env.DEV_SEED_PASSWORD },
      });
      expect(login.ok()).toBe(true);
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto('/');
      const title = { student: '学习工作台', teacher: '教学工作台', admin: '机构工作台' }[role];
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();

      // Selecting through the account menu must update the adjacent top-bar control too.
      const account = page.getByRole('button', { name: /的账号菜单$/ });
      await account.focus();
      await account.press('Enter');
      await expect(account).toHaveAttribute('aria-expanded', 'true');
      const appearance = page.getByRole('menuitem', { name: /^外观主题/ });
      await expect(appearance).toBeVisible();
      await page.keyboard.press('Tab');
      await expect(page.getByRole('menuitem', { name: '个人资料与安全' })).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(appearance).toBeFocused();
      await appearance.press('ArrowRight');
      await expect(page.getByRole('menuitemradio', { name: '浅色' })).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(page.getByRole('menuitemradio', { name: '深色' })).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(modeButton(page)).toHaveAccessibleName('切换主题，当前深色');
      const corePages =
        role === 'student'
          ? [
              '/',
              '/analytics',
              '/algorithms',
              '/algorithms/maximum-subarray',
              '/academics/modules/sql-lab',
              '/notes',
              '/planner',
              '/focus',
              '/notifications',
              '/programming',
              '/programming/creative',
            ]
          : role === 'admin'
            ? ['/', '/admin/audit', '/admin/audit?tab=jobs']
            : ['/', '/grading'];
      for (const mode of ['dark', 'light'] as const) {
        if (mode === 'light') await choose(page, '浅色');
        for (const path of corePages) {
          await test.step(`${mode} ${path}`, async () => {
            await page.goto(path);
            await checkMode(page, mode);
            await expect(page.locator('main h1').first()).toBeVisible();
            await expect(page.locator('body')).toHaveCSS(
              'background-color',
              mode === 'dark' ? 'rgb(16, 21, 34)' : 'rgb(245, 247, 251)',
            );
            const layout = await page.evaluate(() => ({
              viewport: innerWidth,
              width: document.documentElement.scrollWidth,
              overflowing: [...document.querySelectorAll('main *')]
                .flatMap((element) => {
                  const bounds = element.getBoundingClientRect();
                  if (bounds.right <= innerWidth || !bounds.width) return [];
                  return [
                    {
                      tag: element.tagName,
                      class: element.getAttribute('class')?.slice(0, 200) || '',
                      width: Math.round(bounds.width),
                      right: Math.round(bounds.right),
                      scrollWidth: element.scrollWidth,
                    },
                  ];
                })
                .slice(0, 30),
            }));
            expect(layout.width <= layout.viewport, JSON.stringify(layout)).toBe(true);
            if (['/grading', '/focus', '/notifications'].includes(path)) await checkFilterSelects(page, mode);
            if (path === '/academics/modules/sql-lab') {
              const editor = page.locator('textarea.sql-editor-input');
              await expect(editor).toBeVisible();
              await expect(editor).toHaveCSS(
                'background-color',
                mode === 'dark' ? 'rgb(32, 42, 59)' : 'rgb(248, 250, 252)',
              );
            }
            if (path === '/algorithms/maximum-subarray') {
              const editor = page.locator('.algo-professional-editor');
              await expect(editor).toHaveClass(mode === 'dark' ? /is-dark/ : /is-light/);
              if (width === 1440)
                await expect(editor.locator('.monaco-editor').first()).toHaveClass(
                  mode === 'dark' ? /vs-dark/ : /\bvs\b/,
                );
            }
          });
        }
      }
      expect(errors).toEqual([]);
    });
  }
}
