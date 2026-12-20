import { expect, test, type Download } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

function isolated() {
  try {
    const database = new URL(process.env.DATABASE_URL!);
    const web = new URL(process.env.WEB_BASE_URL!);
    return (
      process.env.NODE_ENV === 'test' &&
      /review|test/i.test(database.pathname) &&
      [database, web].every((url) => ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    );
  } catch {
    return false;
  }
}
test.skip(!isolated(), '需要本地隔离测试库和生产构建');
test.use({ actionTimeout: 15000 });
async function contents(download: Download) {
  return readFile((await download.path())!, 'utf8');
}

for (const width of [1440, 390])
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`独立笔记 Markdown 编辑、阅读、复制与筛选全文导出 · ${width}px ${colorScheme}`, async ({
      page,
      context,
    }) => {
      const db = new PrismaClient();
      const marker = 'Markdown-' + randomUUID().slice(0, 8);
      const title = marker + ' · 查询复盘';
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      const viewport = { width, height: width === 390 ? 844 : 900 };
      const shot = async (name: string) => {
        if (process.env.UI_ROUND7_ARTIFACTS)
          await page.screenshot({
            path: join(
              process.env.UI_ROUND7_ARTIFACTS,
              'markdown-' + name + '-' + width + '-' + colorScheme + '.png',
            ),
            animations: 'disabled',
          });
      };
      try {
        await page.setViewportSize(viewport);
        await page.emulateMedia({ colorScheme });
        await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
          origin: process.env.WEB_BASE_URL,
        });
        const login = await page.request.post('/api/auth/login', {
          data: { username: 'student', password: process.env.DEV_SEED_PASSWORD },
        });
        expect(login.ok()).toBe(true);
        const { user } = await login.json();
        await db.standaloneNote.createMany({
          data: Array.from({ length: 13 }, (_, index) => ({
            userId: user.id,
            organizationId: user.organizationId,
            title: marker + ' 分页 ' + index,
            body: '第 ' + index + ' 条分页记录',
            category: marker,
          })),
        });
        await page.goto('/notes');
        const narrow = width === 390;
        const search = page.getByLabel('搜索私人笔记', { exact: true });
        await search.fill(marker + '-空');
        await search.press('Enter');
        await expect(page.getByText('没有符合条件的私人笔记')).toBeVisible();
        await expect(page.getByRole('button', { name: '导出筛选笔记' })).toBeDisabled();
        await page.getByRole('button', { name: '新建笔记', exact: true }).click();
        const dialog = page.getByRole('dialog', { name: '新建独立笔记' });
        await dialog.getByLabel('笔记标题').fill(title);
        await dialog.getByLabel('分类（可选）').fill(marker);
        const body = dialog.getByLabel('笔记内容');
        await body.fill('查询');
        await body.selectText();
        await dialog.getByRole('button', { name: '加粗', exact: true }).click();
        await expect(body).toHaveValue('**查询**');
        // Move the caret immediately after another format command. A delayed
        // selection restore must never overwrite this newer editing action.
        const selection = await dialog.getByRole('button', { name: '插入标题' }).evaluate(async (button) => {
          const editor = button.closest('[role="dialog"]')!.querySelector('textarea')!;
          button.click();
          await Promise.resolve();
          editor.setSelectionRange(0, 0);
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          return [editor.selectionStart, editor.selectionEnd];
        });
        expect(selection).toEqual([0, 0]);
        const text =
          '# 数据库复盘\n\n**连接条件** 和 `LEFT JOIN`\n\n- 先过滤\n- 再分组\n\n> 只统计有效记录\n\n```sql\nSELECT count(*)\nFROM records;\n```\n\n[不可导航](data:text/plain,example)';
        const sql = 'SELECT count(*)\nFROM records;\n-- ' + '记录'.repeat(55);
        const content = text.replace('SELECT count(*)\nFROM records;', sql);
        await body.fill(content);
        await expect(body).toHaveValue(content);
        const selectedView = narrow ? '预览' : '分栏';
        await dialog
          .locator('label')
          .filter({ has: page.getByRole('radio', { name: selectedView, exact: true }) })
          .click();
        const preview = dialog.getByRole('article', { name: 'Markdown 预览' });
        await expect(preview.getByRole('heading', { name: '数据库复盘' })).toBeVisible();
        await expect(preview.getByRole('link')).toHaveCount(0);
        await expect(dialog.getByRole('radio', { name: '分栏', exact: true })).toHaveCount(narrow ? 0 : 1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
        await shot('editor');
        await dialog.getByRole('button', { name: '保存笔记', exact: true }).click();
        await expect(dialog).toBeHidden();
        await search.fill(marker);
        await search.press('Enter');
        const card = page
          .locator('.note-card')
          .filter({ has: page.getByRole('heading', { name: title, exact: true }) });
        const readButton = card.getByRole('button', { name: '查看全文', exact: true });
        await readButton.click();
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect(readButton).toBeFocused();
        await readButton.press('Enter');
        const reader = page.getByRole('dialog', { name: title, exact: true });
        await expect(reader.getByRole('listitem')).toHaveCount(2);
        await reader.getByRole('button', { name: '复制代码', exact: true }).click();
        await expect(reader.getByRole('status')).toHaveText('已复制');
        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(sql);
        expect(await reader.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
        if (narrow)
          expect(await reader.locator('pre').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
        await shot('reader');
        const individual = page.waitForEvent('download');
        await reader.getByRole('button', { name: '导出 .md', exact: true }).click();
        const file = await individual;
        expect(file.suggestedFilename()).toBe(title + '.md');
        const md = await contents(file);
        expect(md).toContain('updatedAt:');
        expect(md).toContain(content);
        await page.keyboard.press('Escape');
        await expect(reader).toBeHidden();
        await expect(readButton).toBeFocused();
        const bulk = page.waitForEvent('download');
        await page.getByRole('button', { name: '导出筛选笔记', exact: true }).click();
        const combined = await contents(await bulk);
        for (let i = 0; i < 13; i++) expect(combined).toContain('第 ' + i + ' 条分页记录');
        expect(combined).toContain(content);
        expect(combined.match(/^## /gm)).toHaveLength(14);
        expect(errors).toEqual([]);
      } finally {
        await db.standaloneNote.deleteMany({ where: { category: marker } });
        await db.$disconnect();
      }
    });
  }
