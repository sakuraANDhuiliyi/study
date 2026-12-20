import type { User } from '../../api';
import { navigationFor } from './catalog';

type Stroke = Pick<
  KeyboardEvent,
  | 'key'
  | 'code'
  | 'shiftKey'
  | 'altKey'
  | 'metaKey'
  | 'ctrlKey'
  | 'isComposing'
  | 'keyCode'
  | 'repeat'
  | 'defaultPrevented'
>;
type Target = {
  tagName?: string;
  getAttribute?(attribute: string): string | null;
  classList?: { contains(name: string): boolean };
  isContentEditable?: boolean;
};

export function opensShortcutGuide(event: Stroke, path: readonly Target[]) {
  if (
    event.defaultPrevented ||
    event.repeat ||
    event.isComposing ||
    event.keyCode === 229 ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey
  )
    return false;
  if (event.key !== '?' && !(event.key === '/' && event.shiftKey && event.code === 'Slash')) return false;
  return !path.some((node) => {
    const editable = node.getAttribute?.('contenteditable');
    const role = node.getAttribute?.('role') ?? '';
    return (
      /^(INPUT|SELECT|TEXTAREA)$/i.test(node.tagName ?? '') ||
      node.isContentEditable ||
      (editable != null && editable.toLowerCase() !== 'false') ||
      ['textbox', 'searchbox', 'combobox', 'spinbutton', 'dialog'].includes(role) ||
      node.classList?.contains('monaco-editor')
    );
  });
}

type Row = [key: string, action: string];
export function shortcutGroups(user?: User) {
  if (!user)
    return [
      {
        title: '登录与注册',
        rows: [
          ['?', '在表单输入区外打开快捷键指南'],
          ['Esc', '关闭快捷键指南'],
          ['Tab', '移至下一项控件'],
          ['Enter', '在表单输入框中提交'],
        ] as Row[],
      },
    ];
  const paths = new Set(navigationFor(user).flatMap((group) => group.items.map((item) => item.path)));
  const groups: { title: string; rows: Row[] }[] = [
    {
      title: '全局导航',
      rows: [
        ['Ctrl / ⌘ + K', '打开快捷搜索'],
        ['?', '在编辑区外打开快捷键指南'],
        ['Esc', '关闭指南、快捷搜索或移动导航'],
        ['↑ / ↓', '在快捷搜索中选择结果'],
        ['Enter', '打开选中的搜索结果'],
      ],
    },
  ];
  if (user.role === 'STUDENT' && paths.has('/') && user.permissions.includes('learning.use'))
    groups.push({
      title: '学习行动清单',
      rows: [
        ['← / →', '在清单标签上切换相邻时段'],
        ['Home / End', '在清单标签上切到首项或末项'],
      ],
    });
  if (paths.has('/algorithms'))
    groups.push({
      title: '算法编辑器',
      rows: [
        ['Ctrl / ⌘ + Enter', '运行代码'],
        ['Ctrl / ⌘ + Shift + Enter', '提交评测'],
        ['Ctrl / ⌘ + S', '保存代码'],
        ['Ctrl / ⌘ + F', '在专业编辑器中查找'],
        ['Tab', '在简易编辑器中缩进'],
        ['← / →', '聚焦分栏线时调整宽度'],
        ['Esc', '退出编辑器全屏'],
      ],
    });
  if (paths.has('/programming'))
    groups.push({
      title: '编程工作室',
      rows: [
        ['Ctrl / ⌘ + S', '保存项目'],
        ['Ctrl / ⌘ + Enter', '在编辑器中运行预览'],
      ],
    });
  if (paths.has('/academics'))
    groups.push({ title: 'SQL 实验台', rows: [['Ctrl / ⌘ + Enter', '在 SQL 输入区运行并保存结果']] });
  if (paths.has('/communication') && user.permissions.includes('communication.write'))
    groups.push({ title: '交流中心 · 私信', rows: [['Ctrl / ⌘ + Enter', '在私信输入区发送消息']] });
  if (paths.has('/courses') && user.role === 'STUDENT' && user.permissions.includes('learning.use'))
    groups.push({ title: '课时笔记', rows: [['Esc', '在伴读编辑区内收起笔记']] });
  return groups;
}
