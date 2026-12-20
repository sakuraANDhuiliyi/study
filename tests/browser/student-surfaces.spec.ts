import { test, expect, type Page } from '@playwright/test';

async function signIn(page: Page) {
  const login = await page.request.post('/api/auth/login', {
    data: { username: 'student', password: process.env.DEV_SEED_PASSWORD },
  });
  expect(login.ok()).toBeTruthy();
}

test('登录页页脚和注册按钮均在桌面首屏，模式可用键盘立即切换', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  const footer = page.getByText('课程学习 · 作业考试 · 交流反馈', { exact: true });
  const recovery = page.getByRole('button', { name: '使用预留恢复码恢复账号' });
  await expect(footer).toBeInViewport({ ratio: 1 });
  await expect(recovery).toBeVisible();
  const login = page.getByRole('radio', { name: '账号登录' });
  const register = page.getByRole('radio', { name: '个人注册' });
  await login.focus();
  await login.press('ArrowRight');
  await expect(register).toBeChecked();
  await expect(page.getByLabel('确认密码', { exact: true })).toHaveAttribute('placeholder', '请再次输入密码');
  await expect(page.getByRole('button', { name: '注册并开始学习' })).toBeInViewport({ ratio: 1 });
  await expect(recovery).toHaveCount(0);
  await expect(page.getByText('开发环境账号', { exact: true })).toHaveCount(0);
  await register.press('ArrowLeft');
  await expect(login).toBeChecked();
  await expect(recovery).toBeVisible();
});

test('讨论筛选在桌面同行，日期读写、键盘打开帖子和举报仍然可用', async ({ page }) => {
  await signIn(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/communication');
  const pane = page.getByRole('tabpanel', { name: '课程讨论' });
  await expect(pane).toHaveCSS('cursor', 'default');
  const start = page.getByLabel('讨论开始日期');
  const author = page.getByRole('combobox', { name: '讨论作者' });
  const startY = (await start.boundingBox())!.y;
  expect(Math.abs((await author.boundingBox())!.y - startY)).toBeLessThan(6);
  const filtered = page.waitForResponse((r) => {
    const url = new URL(r.url());
    return (
      url.pathname === '/api/communication/posts' &&
      url.searchParams.get('createdFrom') === '2020-01-01T16:00:00.000Z' &&
      r.ok()
    );
  });
  await start.fill('2020-01-02');
  await filtered;
  const post = pane.locator('article').first();
  await post.getByRole('heading').getByRole('button').press('Enter');
  const detail = page.getByRole('dialog', { name: '课程讨论' });
  await expect(detail).toBeVisible();
  await detail.getByRole('button', { name: 'Close' }).click();
  await post.getByRole('button', { name: '举报' }).click();
  await expect(page.getByRole('dialog', { name: '举报讨论内容' })).toBeVisible();
});

test('作业列表使用课程标题、个人补交与豁免信息，保留已发布和已提交状态', async ({ page }) => {
  await signIn(page);
  const before = '2020-01-01T00:00:00Z',
    later = '2099-01-01T00:00:00Z';
  const entries = [
    { title: '已截止的作业' },
    { title: '仍可迟交的作业', allowLate: true },
    { title: '个人延期的作业', myException: { allowUntil: later, exempt: false } },
    { title: '免交的作业', myException: { allowUntil: null, exempt: true } },
    { title: '已经交过的作业', submissions: [{ status: 'submitted', late: true }] },
  ];
  await page.route(
    (url) => url.pathname === '/api/assignments',
    (route) =>
      route.fulfill({
        json: {
          total: entries.length,
          page: 1,
          pageSize: 12,
          items: entries.map((row, i) => ({
            id: String(i),
            courseTitle: '数据结构',
            opensAt: before,
            dueAt: before,
            allowLate: false,
            status: 'published',
            maxAttempts: 2,
            totalCents: 10000,
            submissions: [],
            ...row,
          })),
        },
      }),
  );
  await page.goto('/assignments');
  const row = (i: number) =>
    page.getByRole('row').filter({ has: page.getByRole('link', { name: entries[i].title, exact: true }) });
  await expect(row(0)).toContainText('所属课程 · 数据结构');
  await expect(row(0)).toContainText('已发布');
  await expect(row(0)).toContainText('逾期未提交');
  await expect(row(1)).toContainText('逾期可补交');
  await expect(row(2)).toContainText('个人补交至');
  await expect(row(2)).toContainText('补交期限内');
  await expect(row(3)).toContainText('已豁免');
  await expect(row(3)).not.toContainText('逾期');
  await expect(row(4)).toContainText('已提交');
  await expect(row(4).getByText('迟交', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(row(0).getByText('逾期未提交', { exact: true })).toBeInViewport({ ratio: 1 });
  await expect(row(0).getByRole('button', { name: '查看作业' })).toBeInViewport({ ratio: 1 });
});
