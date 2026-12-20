import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { User } from '../apps/web/src/api';
import { opensShortcutGuide, shortcutGroups } from '../apps/web/src/components/navigation/shortcuts';

const question = {
  key: '?',
  code: 'Slash',
  shiftKey: true,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  repeat: false,
  keyCode: 0,
  isComposing: false,
  defaultPrevented: false,
};
const target = (tagName: string, attrs: Record<string, string> = {}, classes: string[] = []) => ({
  tagName,
  getAttribute: (name: string) => attrs[name] ?? null,
  classList: { contains: (name: string) => classes.includes(name) },
});

test('指南识别问号和 Shift+/，忽略 IME、修饰组合、长按与已处理按键', () => {
  assert.equal(opensShortcutGuide(question, [target('BUTTON')]), true);
  assert.equal(opensShortcutGuide({ ...question, key: '/' }, []), true);
  for (const change of [
    { key: '/', shiftKey: false },
    { key: 'a' },
    { ctrlKey: true },
    { metaKey: true },
    { altKey: true },
    { repeat: true },
    { isComposing: true },
    { keyCode: 229 },
    { defaultPrevented: true },
  ]) {
    assert.equal(opensShortcutGuide({ ...question, ...change }, []), false);
  }
});
test('嵌套编辑区、原生输入、辅助技术输入角色及 Monaco 的按键属于编辑器', () => {
  for (const node of [
    target('input'),
    target('TEXTAREA'),
    target('SELECT'),
    target('div', { role: 'textbox' }),
    target('div', { role: 'combobox' }),
    target('div', { contenteditable: '' }),
    target('div', { contenteditable: 'plaintext-only' }),
    target('div', {}, ['monaco-editor']),
    target('dialog', { role: 'dialog' }),
    { isContentEditable: true },
  ])
    assert.equal(opensShortcutGuide(question, [target('SPAN'), node, target('BODY')]), false);
  assert.equal(opensShortcutGuide(question, [target('DIV', { contenteditable: 'false' })]), true);
});
test('指南按当前授权展示模块；未登录仅有登录表单键', () => {
  const user: User = {
    id: 's',
    name: '学习者',
    username: 's',
    organizationId: 'org',
    role: 'STUDENT',
    roles: ['STUDENT'],
    accountMode: 'ORGANIZATION',
    permissions: ['learning.use', 'course.read'],
  };
  const getTitles = (u?: User) => shortcutGroups(u).map((group) => group.title);
  assert.ok(getTitles(user).includes('算法编辑器'));
  assert.ok(getTitles(user).includes('SQL 实验台'));
  assert.ok(
    !getTitles({ ...user, features: { practice: false, communication: true, live: true } }).includes(
      'SQL 实验台',
    ),
  );
  assert.ok(!getTitles({ ...user, role: 'TEACHER' }).includes('编程工作室'));
  assert.deepEqual(getTitles(), ['登录与注册']);
});
