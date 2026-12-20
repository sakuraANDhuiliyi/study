import { expect, test } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { randomBytes, randomUUID } from 'node:crypto';
import { hashPasswordAsync } from '../../apps/api/src/auth/password';

const web = process.env.WEB_BASE_URL || 'http://localhost:5173';
const api = process.env.TEST_BASE_URL || process.env.TEST_API_URL;
const dbUrl = new URL(process.env.DATABASE_URL || 'postgresql://localhost/none');
const local = (name: string) => ['localhost', '127.0.0.1', '[::1]'].includes(name);
const isolated =
  process.env.NODE_ENV !== 'production' &&
  !!api &&
  local(new URL(api).hostname) &&
  local(new URL(web).hostname) &&
  local(dbUrl.hostname) &&
  /review/i.test(dbUrl.pathname);
test.skip(!isolated, 'Requires the disposable loopback browser/API review database');
test.use({ screenshot: 'off', trace: 'off', video: 'off', actionTimeout: 12000 });

test('真实笔记在学生、教师与个人空间各自持久化，按来源筛选且不能查看另一身份的内容', async ({ page }) => {
  test.setTimeout(90000);
  const db = new PrismaClient();
  const marker = '独立笔记-' + randomUUID().slice(0, 8);
  const username = 'nb' + randomUUID().replaceAll('-', '').slice(0, 14);
  const password = randomBytes(20).toString('hex') + 'Aa2!';
  let organizationId = '',
    userId = '';
  try {
    const personal = await db.organization.create({ data: { name: marker, kind: 'PERSONAL' } });
    organizationId = personal.id;
    const user = await db.user.create({
      data: {
        username,
        name: '独立笔记验收',
        passwordHash: await hashPasswordAsync(password),
        accountMode: 'PERSONAL',
        organizationId,
        personalOrganizationId: organizationId,
        roles: { create: { roleId: 'STUDENT' } },
      },
    });
    userId = user.id;
    for (const [index, account] of ['student', 'teacher', username].entries()) {
      const session = await page.request.post(web + '/api/auth/login', {
        headers: { Origin: web },
        data: {
          username: account,
          password: account === username ? password : process.env.DEV_SEED_PASSWORD,
        },
      });
      expect(session.ok(), 'The isolated user can sign in').toBe(true);
      await page.emulateMedia({ colorScheme: index === 1 ? 'light' : 'dark' });
      await page.setViewportSize(index === 1 ? { width: 1440, height: 900 } : { width: 390, height: 844 });
      await page.goto('/notes');
      const search = page.getByLabel('搜索私人笔记', { exact: true });
      await search.fill(marker);
      await search.press('Enter');
      await expect(page.getByText('没有符合条件的私人笔记')).toBeVisible();
      if (index === 2) {
        await expect(page.getByRole('button', { name: '写一篇学习笔记' })).toBeVisible();
        await expect(page.getByRole('link', { name: '前往课程记笔记' })).toHaveCount(0);
      } else {
        await page.getByRole('combobox', { name: '笔记来源' }).press('ArrowDown');
        await page.locator('.ant-select-dropdown:visible').getByText('独立笔记', { exact: true }).click();
      }
      const title = marker + '-' + index;
      await page.getByRole('button', { name: '新建笔记', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: '新建独立笔记' });
      await dialog.getByLabel('笔记标题').fill(title);
      await dialog.getByLabel('分类（可选）').fill('课程复盘');
      await dialog.getByLabel('笔记内容').fill('第一段\n第二段');
      await dialog.getByRole('button', { name: '保存笔记' }).click();
      const card = page
        .locator('.note-card')
        .filter({ has: page.getByRole('heading', { name: title, exact: true }) });
      await expect(card).toContainText('课程复盘');
      await card.getByRole('button', { name: '置顶', exact: true }).click();
      await expect(card.getByRole('button', { name: '取消置顶', exact: true })).toBeVisible();
      await page.reload();
      await card.getByRole('button', { name: '编辑笔记', exact: true }).click();
      const edit = page.getByRole('dialog', { name: '编辑独立笔记' });
      await expect(edit.getByLabel('笔记内容')).toHaveValue('第一段\n第二段');
      await expect(edit.getByRole('switch', { name: '置顶这条笔记' })).toBeChecked();
      await edit.getByRole('button', { name: '取消', exact: true }).click();
      if (index > 0) {
        await card.getByRole('button', { name: '删除' + title }).click();
        await page.getByRole('button', { name: '确认删除', exact: true }).click();
        await expect(card).toHaveCount(0);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  } finally {
    await page.close().catch(() => {});
    try {
      await db.standaloneNote.deleteMany({ where: { title: { startsWith: marker } } });
      if (userId) {
        await db.session.deleteMany({ where: { userId } });
        await db.auditLog.deleteMany({ where: { organizationId } });
        await db.userRole.deleteMany({ where: { userId } });
        await db.user.delete({ where: { id: userId } });
      }
      if (organizationId) await db.organization.delete({ where: { id: organizationId } });
    } finally {
      await db.$disconnect();
    }
  }
});
