import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  const login = await page.request.post('/api/auth/login', {
    data: { username: 'student', password: process.env.DEV_SEED_PASSWORD },
  });
  expect(login.ok()).toBeTruthy();
});

test('桌面命令面板仅搜索可访问页面，键盘选择后回顶，详情面包屑可返回', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '学习工作台', exact: true })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 700));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);

  const trigger = page.getByRole('button', { name: '快捷搜索', exact: true });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: '快捷搜索' });
  const input = dialog.getByRole('combobox', { name: '搜索页面' });
  await expect(input).toBeFocused();
  await input.fill('/admin');
  await expect(dialog.getByRole('status')).toHaveText('没有找到匹配的页面');
  await expect(dialog.getByRole('option')).toHaveCount(0);
  await input.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  await page.keyboard.press('Meta+k');
  await input.fill('学习');
  await expect(input).toHaveAttribute('aria-activedescendant', /.+/);
  const initial = await input.getAttribute('aria-activedescendant');
  await input.press('ArrowDown');
  await expect(input).not.toHaveAttribute('aria-activedescendant', initial!);
  await input.press('ArrowUp');
  await expect(input).toHaveAttribute('aria-activedescendant', initial!);
  await input.fill('/academics');
  await expect(dialog.getByRole('option', { name: '专业学习中心', exact: true })).toBeVisible();
  await input.press('Enter');
  await expect(page).toHaveURL(/\/academics$/);
  await expect(page.getByRole('heading', { name: '专业学习中心', exact: true })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => [window.scrollY, document.querySelector('main')!.scrollTop]))
    .toEqual([0, 0]);

  await page.goto('/academics/modules/sql-lab');
  const breadcrumbs = page.getByRole('navigation', { name: '面包屑' });
  const detail = page.getByRole('main').getByRole('heading', { level: 1 });
  await expect(detail).toContainText(/SQL/i);
  await expect(breadcrumbs).toContainText(await detail.innerText());
  await breadcrumbs.getByRole('link', { name: '返回专业学习中心' }).click();
  await expect(page).toHaveURL(/\/academics$/);
  const sidebar = page.getByRole('navigation', { name: '主导航' });
  const current = sidebar.getByRole('link', { name: '专业学习中心', exact: true });
  await current.click();
  await expect(current).not.toHaveCSS('outline-style', 'solid');
  await current.press('Tab');
  const keyboardLink = sidebar.locator('a:focus-visible');
  await expect(keyboardLink).toHaveCSS('outline-style', 'solid');

  // The filter mounts before the report makes the page tall enough to reach it.
  let showReport!: () => void;
  const pendingReport = new Promise<void>((resolve) => {
    showReport = resolve;
  });
  await page.route(
    (url) => url.pathname === '/api/analytics',
    async (route) => {
      await pendingReport;
      await route.continue();
    },
  );
  const courseFilter = page.getByRole('combobox', { name: '课程筛选' });
  try {
    await page.goto('/analytics#analytics-course');
    await expect(courseFilter).toBeVisible();
  } finally {
    showReport();
  }
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await expect
    .poll(() =>
      courseFilter.evaluate((element) =>
        Math.round(
          element.getBoundingClientRect().top -
            document.querySelector('.topbar')!.getBoundingClientRect().bottom,
        ),
      ),
    )
    .toBeGreaterThanOrEqual(0);
});

test('手机分组偏好跨刷新保留，命令跳转关闭抽屉并展开目标分组', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/academics');
  const open = page.getByRole('button', { name: '打开导航', exact: true });
  await open.click();
  const sidebar = page.getByRole('navigation', { name: '主导航' });
  const group = sidebar.getByRole('button', { name: '协作与交流', exact: true });
  await expect(group).toHaveAttribute('aria-expanded', 'true');
  await group.click();
  await expect(group).toHaveAttribute('aria-expanded', 'false');
  await page.reload();
  await open.click();
  await expect(group).toHaveAttribute('aria-expanded', 'false');

  await page.keyboard.press('Control+k');
  const input = page.getByRole('combobox', { name: '搜索页面' });
  await input.fill('/communication');
  await expect(page.getByRole('option', { name: '交流中心', exact: true })).toBeVisible();
  await input.press('Enter');
  await expect(page).toHaveURL(/\/communication$/);
  await expect(open).toHaveAttribute('aria-expanded', 'false');
  await open.click();
  await expect(group).toHaveAttribute('aria-expanded', 'true');
  await expect(sidebar.getByRole('link', { name: '交流中心', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('已打开的学生页面重新获取权限后才展示命令，组织关闭练习后移除相关入口', async ({ page }) => {
  await page.goto('/notes');
  await expect(
    page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '算法练习', exact: true }),
  ).toBeVisible();

  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/auth/me', async (route) => {
    const response = await route.fetch();
    const profile = await response.json();
    await hold;
    await route.fulfill({
      response,
      json: {
        ...profile,
        user: { ...profile.user, features: { ...profile.user.features, practice: false } },
      },
    });
  });
  try {
    const refreshing = page.waitForRequest((request) => new URL(request.url()).pathname === '/api/auth/me');
    await page.getByRole('button', { name: '快捷搜索', exact: true }).click();
    await refreshing;
    const dialog = page.getByRole('dialog', { name: '快捷搜索' });
    await expect(dialog.getByRole('status')).toContainText('正在读取');
    await expect(dialog.getByRole('option')).toHaveCount(0);
    release();
    await expect(dialog.getByRole('option', { name: '我的笔记', exact: true })).toBeVisible();
    await dialog.getByRole('combobox', { name: '搜索页面' }).fill('/algorithms');
    await expect(dialog.getByRole('option')).toHaveCount(0);
  } finally {
    release();
  }
});

for (const [platform, width, height, hint] of [
  ['MacIntel', 1440, 900, '⌘K'],
  ['Win32', 390, 844, 'Ctrl+K'],
] as const) {
  test(`${platform} 快捷键提示与两种快捷键均可用，首按 Esc 关闭进入动画中的面板`, async ({ page }) => {
    page.setDefaultTimeout(5000);
    await page.addInitScript((value) => Object.defineProperty(navigator, 'platform', { value }), platform);
    await page.setViewportSize({ width, height });
    await page.goto('/');
    const trigger = page.getByRole('button', { name: '快捷搜索' });
    const dialog = page.getByRole('dialog', { name: '快捷搜索' });
    async function expectImmediateReopenTarget() {
      const hit = await trigger.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
      });
      expect(hit, '关闭后触发按钮中心应立即可点击').toBe(true);
    }
    await expect(trigger.locator('kbd')).toHaveText(hint);
    // Both events can arrive before React mounts the dialog or moves focus.
    await trigger.evaluate((opener: HTMLButtonElement) => {
      opener.focus();
      opener.click();
      opener.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(dialog).toBeHidden();
    if (platform === 'MacIntel') {
      const pressPhysicalK = (key: string, isComposing = false) =>
        trigger.dispatchEvent('keydown', { key, code: 'KeyK', ctrlKey: true, isComposing });
      for (const key of ['Unidentified', '\u000b']) {
        await pressPhysicalK(key);
        await expect(trigger).toHaveAttribute('aria-expanded', 'true');
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
      }
      await pressPhysicalK('Unidentified', true);
      await pressPhysicalK('é');
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    }
    for (const shortcut of ['Control+k', 'Meta+k']) {
      await test.step(`${shortcut} 打开后首按 Escape`, async () => {
        await page.keyboard.press(shortcut);
        await expect(trigger).toHaveAttribute('aria-expanded', 'true');
        await page.keyboard.press('Escape');
        await expect(trigger).toHaveAttribute('aria-expanded', 'false');
        await expectImmediateReopenTarget();
        await expect(dialog).toBeHidden();
      });
    }
    if (width === 1440) {
      const nav = page.getByRole('navigation', { name: '主导航' });
      const last = nav.getByRole('link', { name: '成绩复核', exact: true });
      await expect(last).toBeInViewport({ ratio: 1 });
      expect(await nav.evaluate((node) => node.scrollTop)).toBe(0);
    } else {
      await test.step('点击重开、键盘选择末行并检查底部留白', async () => {
        await trigger.click();
        const input = dialog.getByRole('combobox', { name: '搜索页面' });
        await expect(input).toBeFocused();
        const last = dialog.getByRole('option').last();
        await expect(last).toBeVisible();
        await input.press('ArrowUp');
        await expect(last).toHaveAttribute('aria-selected', 'true');
        await expect(last).toBeInViewport({ ratio: 1 });
        const row = await last.boundingBox();
        const footer = await dialog.getByText('Esc 关闭', { exact: true }).boundingBox();
        expect(footer!.y - (row!.y + row!.height)).toBeGreaterThanOrEqual(8);
        await input.press('Escape');
        await expect(trigger).toBeFocused();
        await expectImmediateReopenTarget();
        await trigger.click();
        await expect(input).toBeFocused();
      });
    }
  });
}

test('学生首页桌面筛选同行，手机先读概览和课程，Tab 接续行动清单', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const board = page.getByRole('region', { name: '我的学习行动清单' });
  const overview = page.getByRole('region', { name: '学生学习概览' });
  const course = overview.locator('.lms-dash-course').last();
  await expect(course).toBeVisible();
  const filterButtons = board.getByRole('form', { name: '学习行动筛选' }).getByRole('button');
  await expect(filterButtons).toHaveCount(3);
  const rowTops = () =>
    filterButtons.evaluateAll(
      (buttons) => new Set(buttons.map((button) => Math.round(button.getBoundingClientRect().top))).size,
    );
  expect(await rowTops()).toBe(1);
  const left = await overview.boundingBox();
  const right = await board.boundingBox();
  expect(right!.x).toBeGreaterThanOrEqual(left!.x + left!.width);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(overview.getByRole('heading', { name: '学习概览' })).toBeInViewport();
  const actions = await board.boundingBox();
  const courseBox = await course.boundingBox();
  expect(actions!.y).toBeGreaterThanOrEqual(courseBox!.y + courseBox!.height);
  const nextHeading = await page.getByRole('heading', { name: '学习活动', exact: true }).boundingBox();
  expect(nextHeading!.y).toBeGreaterThan(actions!.y + actions!.height);
  expect(await rowTops()).toBe(1);
  await course.focus();
  await page.keyboard.press('Tab');
  await expect(board.getByRole('link', { name: '安排个人待办' })).toBeFocused();
  await page.keyboard.press('Tab');
  const source = board.getByRole('combobox', { name: '学习行动来源' });
  await expect(source).toBeFocused();
  await expect(source).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Tab');
  await expect(board.getByRole('combobox', { name: '学习行动课程' })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
