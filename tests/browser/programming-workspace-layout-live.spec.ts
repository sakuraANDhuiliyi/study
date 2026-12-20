import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const origin = process.env.WEB_BASE_URL || process.env.TEST_BASE_URL || '';
const local = (value?: string) => {
  try {
    return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(value || '').hostname);
  } catch {
    return false;
  }
};
test.skip(
  !local(origin) ||
    !local(process.env.DATABASE_URL) ||
    !/review|test/i.test(new URL(process.env.DATABASE_URL || 'postgresql://localhost/none').pathname) ||
    process.env.NODE_ENV === 'production',
  '需要本机隔离测试数据库和真实服务',
);
test.use({ screenshot: 'off', trace: 'off', video: 'off' });

for (const width of [1440, 390])
  for (const theme of ['light', 'dark'] as const) {
    test(`项目检索、工作区布局和隔离实时预览 · ${width}px ${theme}`, async ({ page }, info) => {
      test.setTimeout(85000);
      const title = '交互工作区 ' + randomUUID().slice(0, 8);
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.emulateMedia({ colorScheme: theme });
      const login = await page.request.post('/api/auth/login', {
        data: { username: 'student', password: process.env.DEV_SEED_PASSWORD },
      });
      expect(login.status()).toBe(201);
      const headers = { origin, 'x-csrf-token': (await login.json()).csrfToken };
      const created = await page.request.post('/api/programming/projects', {
        headers,
        data: { title, templateId: 'starter' },
      });
      expect(created.status()).toBe(201);
      const project = await created.json();
      try {
        await page.goto('/programming');
        const search = page.getByRole('textbox', { name: '搜索项目' });
        await search.fill('必定不存在 ' + title);
        await expect(page.getByText('没有匹配的项目', { exact: true })).toBeVisible();
        await search.fill(title);
        const card = page.locator('.programming-project-link').filter({ hasText: title });
        await expect(card).toHaveCount(1);
        await card.click();
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        const codePanel = page.locator('.programming-code-panel'),
          previewPanel = page.locator('.programming-preview-panel');
        await expect(codePanel).toBeVisible();
        const rect = async (s: string) =>
          page.locator(s).evaluate((el) => {
            const { left, top, right, bottom, width, height } = el.getBoundingClientRect();
            return { left, top, right, bottom, width, height };
          });
        const controls = await rect('.programming-workspace-toolbar');
        const editor = await rect('.programming-editor-surface');
        const tree = await rect('.programming-file-tree'),
          limit = await rect('.programming-file-limits');
        expect(limit.top).toBeGreaterThanOrEqual(tree.top);
        expect(limit.bottom).toBeLessThanOrEqual(tree.bottom);
        const count = await rect('.programming-prompt-count');
        expect(count.top).toBeGreaterThanOrEqual((await rect('#programming-ai-prompt')).bottom);
        expect(count.bottom).toBeLessThanOrEqual((await rect('.programming-generate-button')).top);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
        if (width === 390) {
          expect(controls.height).toBeLessThan(160);
          expect(editor.top).toBeLessThan(510);
          await expect(
            page.getByRole('group', { name: '更多项目操作' }).getByRole('button', { name: '复制项目' }),
          ).toBeVisible();
        } else {
          const code = await rect('.programming-code-panel'),
            preview = await rect('.programming-preview-panel');
          expect(code.right).toBeLessThanOrEqual(preview.left);
          expect(preview.top).toBeCloseTo(code.top, 0);
          expect(Math.max(code.bottom, preview.bottom)).toBeLessThanOrEqual(900);
          await page.getByRole('button', { name: '简易编辑器', exact: true }).click();
        }
        const chooseLayout = async (label: string) => {
          const picker = page.getByLabel('工作区布局', { exact: true });
          await picker.getByText(label, { exact: true }).click();
          await expect(picker.getByRole('radio', { name: label, exact: true })).toBeChecked();
        };
        await chooseLayout('仅预览');
        await expect(codePanel).toBeHidden();
        await chooseLayout('仅编辑');
        await expect(previewPanel).toBeHidden();
        const textarea = page.getByRole('textbox', { name: '项目代码编辑器', exact: true });
        await textarea.fill('<!doctype html><html><body><h1>工作台预览</h1></body></html>');
        await page.getByRole('button', { name: '运行预览', exact: true }).click();
        const frame = page.frameLocator('iframe[title="项目运行预览"]');
        await expect(frame.getByRole('heading', { name: '工作台预览' })).toBeVisible();
        await expect(page.locator('iframe[title="项目运行预览"]')).toHaveAttribute(
          'sandbox',
          'allow-scripts',
        );
        if (width === 390) await chooseLayout('分栏');
        await textarea.fill('<!doctype html><html><body><h1>自动同步的草稿</h1></body></html>');
        await expect(frame.getByRole('heading', { name: '自动同步的草稿' })).toBeVisible({ timeout: 18000 });
        // A preview snapshot must never implicitly save an edit.
        const persisted = await page.request.get('/api/programming/projects/' + project.id);
        expect((await persisted.json()).revision).toEqual(project.revision);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({ path: info.outputPath('workspace.png'), animations: 'disabled' });
        if (width === 1440 && theme === 'light') {
          const path = '/api/programming/projects/' + project.id + '/preview';
          const started = Promise.withResolvers<void>();
          const release = Promise.withResolvers<void>();
          await page.route(
            '**' + path,
            async (route) => {
              started.resolve();
              await release.promise;
              await route.continue();
            },
            { times: 1 },
          );
          try {
            await page.getByRole('button', { name: '刷新预览', exact: true }).click();
            await started.promise;
            await page.getByRole('button', { name: '关闭预览', exact: true }).click();
          } finally {
            release.resolve();
          }
          await expect(page.getByRole('button', { name: '运行预览', exact: true })).toBeEnabled();
          await expect(page.locator('iframe[title="项目运行预览"]')).toHaveCount(0);
        }
        expect(errors).toEqual([]);
      } finally {
        expect(
          (await page.request.delete('/api/programming/projects/' + project.id, { headers })).status(),
        ).toBe(200);
      }
    });
  }
