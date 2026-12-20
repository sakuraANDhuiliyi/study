import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { groupPermissions, organizationShortcuts } from '../apps/web/src/components/account/guidance';

test('权限分组保留原标识、仅呈现已获授权条目，扩展权限也可读', () => {
  const labels = {
    'course.read': '查看授权课程',
    'file.upload': '业务附件上传',
    'org.manage': '机构组织管理',
  };
  const groups = groupPermissions(['file.upload', 'course.read', 'course.read', 'custom.one'], labels);
  assert.deepEqual(groups, [
    { title: '课程与学习', permissions: [{ key: 'course.read', name: '查看授权课程' }] },
    { title: '交流与附件', permissions: [{ key: 'file.upload', name: '业务附件上传' }] },
    { title: '其他权限', permissions: [{ key: 'custom.one', name: '其他授权功能' }] },
  ]);
  assert.deepEqual(groupPermissions([], labels), []);
});

test('机构入口跟随角色、资源权限及专业练习功能开关', () => {
  const student = {
    role: 'STUDENT',
    accountMode: 'ORGANIZATION' as const,
    permissions: ['course.read', 'learning.use'],
  };
  const paths = (user: Parameters<typeof organizationShortcuts>[0]) =>
    organizationShortcuts(user).map((item) => item.path);
  assert.deepEqual(paths(student), ['/courses', '/academics', '/analytics']);
  assert.deepEqual(paths({ ...student, permissions: ['learning.use'] }), ['/academics']);
  assert.deepEqual(paths({ ...student, features: { practice: false, communication: true, live: true } }), [
    '/courses',
    '/analytics',
  ]);
  assert.deepEqual(paths({ ...student, accountMode: 'PERSONAL' }), []);
  assert.deepEqual(paths({ ...student, role: 'TEACHER' }), []);
  assert.deepEqual(paths(undefined), []);
});
