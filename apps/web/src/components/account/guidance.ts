import type { User } from '../../api';
import { navigationFor } from '../navigation/catalog';

const permissionSections = [
  { title: '课程与学习', domains: ['course', 'learning'] },
  { title: '测评与成绩', domains: ['question', 'assessment', 'grade'] },
  { title: '交流与附件', domains: ['communication', 'file'] },
  { title: '统计与导出', domains: ['analysis', 'data'] },
  { title: '组织与安全', domains: ['users', 'org', 'roles', 'grants', 'settings', 'audit'] },
];

export function groupPermissions(keys: string[], names: Record<string, string> = {}) {
  const groups = new Map<string, { key: string; name: string }[]>();
  for (const key of new Set(keys)) {
    const domain = key.split('.')[0];
    const section = permissionSections.find(({ domains }) => domains.includes(domain))?.title ?? '其他权限';
    const entries = groups.get(section) ?? [];
    entries.push({ key, name: names[key] || '其他授权功能' });
    groups.set(section, entries);
  }
  return [...permissionSections.map(({ title }) => title), '其他权限'].flatMap((title) => {
    const permissions = groups.get(title);
    return permissions ? [{ title, permissions }] : [];
  });
}

const shortcuts = [
  { path: '/courses', description: '阅读已获授权的课程与课时内容' },
  { path: '/academics', description: '进入专业模块，完成动手练习' },
  { path: '/analytics', description: '查看已发布成绩与知识点掌握情况' },
];

export function organizationShortcuts(
  user?: Pick<User, 'role' | 'accountMode' | 'permissions' | 'features'>,
) {
  if (user?.role !== 'STUDENT' || user.accountMode !== 'ORGANIZATION') return [];
  const available = navigationFor(user).flatMap(({ items }) => items);
  return shortcuts.flatMap(({ path, description }) => {
    const item = available.find((entry) => entry.path === path);
    return item ? [{ ...item, description }] : [];
  });
}
