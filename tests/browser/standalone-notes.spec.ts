import { expect, test, type Page } from '@playwright/test';
import type { StandaloneNote } from '../../apps/web/src/components/notes/types';

const orgStudent = {
  id: 'note-student',
  name: '学习同学',
  role: 'STUDENT',
  roles: ['STUDENT'],
  organizationId: 'fixture-org',
  accountMode: 'ORGANIZATION',
  permissions: ['course.read', 'learning.use'],
};
const stamp = '2026-11-23T04:00:00Z';
const sample: StandaloneNote = {
  id: 'sample',
  title: '图算法复盘',
  category: '期末复习',
  body: '比较有向图与无向图。',
  pinned: false,
  revision: 1,
  updatedAt: stamp,
  createdAt: stamp,
};
const lesson = {
  source: 'lesson',
  id: 'l-note',
  title: '邻接表',
  lessonTitle: '邻接表',
  lessonId: 'lesson',
  courseId: 'course',
  courseTitle: '数据结构',
  preview: '课内讨论',
  pinned: false,
  revision: 1,
  updatedAt: stamp,
};
const card = (page: Page, title: string) =>
  page.locator('.note-card').filter({ has: page.getByRole('heading', { name: title, exact: true }) });

async function setup(page: Page, user = orgStudent) {
  let actor = user;
  const notes = new Map<string, StandaloneNote>([[sample.id, { ...sample }]]);
  const paths: string[] = [];
  await page.route('**/api/**', async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname;
    const json = (value: unknown, status = 200) => route.fulfill({ json: value, status });
    paths.push(path + url.search);
    if (path === '/api/auth/me') return json({ user: actor, csrfToken: 'fixture-' + actor.id });
    if (path === '/api/platform') return json({ name: '知学' });
    if (path === '/api/academics/catalog') return json({ modules: [], majors: [], subjects: [] });
    if (path === '/api/notes') {
      const source = url.searchParams.get('source'),
        search = url.searchParams.get('search') || '',
        pin = url.searchParams.get('pinned');
      const items = [
        ...(actor.accountMode === 'ORGANIZATION' && source !== 'standalone' ? [lesson] : []),
        ...(source !== 'lesson' && actor.id === orgStudent.id
          ? [...notes.values()].map((note) => ({ ...note, source: 'standalone', preview: note.body }))
          : []),
      ].filter(
        (note) =>
          (pin === null || note.pinned === (pin === 'true')) &&
          [note.title, note.preview, 'category' in note && note.category].some(
            (s) => typeof s === 'string' && s.includes(search),
          ),
      );
      return json({ items, total: items.length });
    }
    if (path === '/api/notes/standalone' && request.method() === 'POST') {
      const saved = {
        ...request.postDataJSON(),
        id: 'created',
        revision: 1,
        createdAt: stamp,
        updatedAt: stamp,
      };
      notes.set(saved.id, saved);
      return json(saved, 201);
    }
    if (path.startsWith('/api/notes/standalone/')) {
      const note = notes.get(path.split('/').at(-1)!);
      if (!note) return json({ message: '笔记不存在' }, 404);
      if (request.method() === 'GET') return json(note);
      const { revision, ...patch } = request.postDataJSON();
      if (revision !== note.revision) return json({ message: '版本已变化' }, 409);
      if (request.method() === 'DELETE') {
        notes.delete(note.id);
        return json({ deleted: true });
      }
      Object.assign(note, patch, { revision: revision + 1 });
      return json(note);
    }
    return json({ items: [], total: 0 });
  });
  await page.goto('/notes');
  return {
    notes,
    paths,
    switchActor: (next: typeof orgStudent) => {
      actor = next;
    },
  };
}
async function choose(page: Page, name: string, option: string) {
  await page.getByRole('combobox', { name, exact: true }).press('ArrowDown');
  await page.locator('.ant-select-dropdown:visible').getByText(option, { exact: true }).click();
}

test('桌面独立笔记创建、来源搜索、置顶与确认删除，保留课时入口', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: 'light' });
  const { notes } = await setup(page);
  await expect(page.getByRole('link', { name: '前往课程记笔记' })).toHaveAttribute('href', '/courses');
  await expect(card(page, '邻接表').getByRole('link', { name: '返回课时' })).toHaveAttribute(
    'href',
    '/courses/course?lesson=lesson',
  );
  await page.getByRole('button', { name: '新建笔记', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '新建独立笔记' });
  await dialog.getByRole('button', { name: '保存笔记' }).click();
  await expect(dialog.getByText('请填写笔记标题')).toBeVisible();
  await expect(dialog.getByText('请填写笔记内容')).toBeVisible();
  await dialog.getByLabel('笔记标题').fill('图的表示');
  await dialog.getByLabel('分类（可选）').fill('阶段复习');
  await dialog.getByLabel('笔记内容').fill('比较矩阵和邻接表。\n<img>\n');
  await dialog.getByRole('switch', { name: '置顶这条笔记' }).check();
  await dialog.getByRole('button', { name: '保存笔记' }).click();
  const saved = card(page, '图的表示');
  await expect(saved).toContainText('阶段复习');
  await expect(saved.locator('.note-preview')).toContainText('<img>');
  await expect(saved.locator('.note-preview img')).toHaveCount(0);
  expect(notes.get('created')?.body).toBe('比较矩阵和邻接表。\n<img>\n');
  await choose(page, '笔记来源', '课时笔记');
  await expect(saved).toHaveCount(0);
  await expect(card(page, '邻接表')).toBeVisible();
  await choose(page, '笔记来源', '独立笔记');
  await expect(card(page, '邻接表')).toHaveCount(0);
  const input = page.getByLabel('搜索私人笔记', { exact: true });
  await input.fill('阶段复习');
  await input.press('Enter');
  await choose(page, '笔记置顶筛选', '只看置顶');
  await expect(page.locator('.note-card')).toHaveCount(1);
  await saved.getByRole('button', { name: '取消置顶', exact: true }).click();
  await expect(saved).toHaveCount(0);
  await choose(page, '笔记置顶筛选', '未置顶');
  await saved.getByRole('button', { name: '删除图的表示' }).click();
  await page.getByRole('button', { name: '取消', exact: true }).click();
  await expect(saved).toBeVisible();
  await saved.getByRole('button', { name: '删除图的表示' }).click();
  await page.getByRole('button', { name: '确认删除', exact: true }).click();
  await expect(saved).toHaveCount(0);
  expect(notes.has('created')).toBe(false);
});

test('手机深色个人空间保留专业记录，在编辑冲突后载入最新或仅重试自己的改动', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const { notes, paths } = await setup(page, {
    ...orgStudent,
    accountMode: 'PERSONAL',
    permissions: ['learning.use'],
  });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('button', { name: '写一篇学习笔记' })).toBeVisible();
  await expect(page.getByRole('link', { name: '前往课程记笔记' })).toHaveCount(0);
  await card(page, sample.title).getByRole('button', { name: '编辑笔记' }).click();
  const dialog = page.getByRole('dialog', { name: '编辑独立笔记' });
  await dialog.getByLabel('笔记内容').fill('我的第一个草稿');
  const server = notes.get('sample')!;
  Object.assign(server, { title: '服务器标题', body: '服务器内容', revision: 2 });
  await dialog.getByRole('button', { name: '保存笔记' }).click();
  await expect(dialog.getByText('笔记版本冲突，当前输入已保留')).toBeVisible();
  await expect(dialog.getByLabel('笔记内容')).toHaveValue('我的第一个草稿');
  await dialog.getByRole('button', { name: '载入最新版本' }).click();
  await page.getByRole('button', { name: '载入最新', exact: true }).click();
  await expect(dialog.getByLabel('笔记标题')).toHaveValue('服务器标题');
  await expect(dialog.getByLabel('笔记内容')).toHaveValue('服务器内容');
  await dialog.getByLabel('笔记内容').fill('保留我的正文');
  Object.assign(server, { category: '服务器新分类', pinned: true, revision: 3 });
  await dialog.getByRole('button', { name: '保存笔记' }).click();
  await dialog.getByRole('button', { name: '保留我的输入并重新保存' }).click();
  await page.getByRole('button', { name: '保存我的修改', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(notes.get('sample')).toMatchObject({
    body: '保留我的正文',
    category: '服务器新分类',
    pinned: true,
    revision: 4,
  });
  expect(paths.some((path) => path.startsWith('/api/courses'))).toBe(false);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('角色或组织变化关闭旧编辑器并丢弃迟到的详情', async ({ page }) => {
  const fixture = await setup(page);
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/notes/standalone/sample', async (route) => {
    await wait;
    await route.fulfill({ json: { ...sample, body: '旧角色详情绝不能显示' } }).catch(() => {});
  });
  try {
    const reading = page.waitForRequest('**/api/notes/standalone/sample');
    await card(page, sample.title).getByRole('button', { name: '编辑笔记' }).click();
    await reading;
    fixture.switchActor({
      ...orgStudent,
      id: 'other-user',
      organizationId: 'other-org',
      role: 'TEACHER',
      roles: ['TEACHER'],
      permissions: ['course.read'],
    });
    const changed = page.waitForResponse('**/api/auth/me');
    await page.keyboard.press('Control+k');
    await changed;
    await expect(page.getByRole('dialog', { name: '编辑独立笔记' })).toHaveCount(0);
    release();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: '新建笔记', exact: true })).toBeVisible();
    await expect(card(page, sample.title)).toHaveCount(0);
    await expect(page.getByText('旧角色详情绝不能显示')).toHaveCount(0);
  } finally {
    release();
  }
});
