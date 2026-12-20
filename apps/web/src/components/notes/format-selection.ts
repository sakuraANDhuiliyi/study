export type NoteFormat = 'heading' | 'bold' | 'code' | 'list';

export function formatSelection(value: string, start: number, end: number, format: NoteFormat) {
  const selected = value.slice(start, end);
  let content = selected || { heading: '标题', bold: '加粗文字', code: '代码', list: '列表项' }[format];
  let prefix = '';
  let suffix = '';
  if (format === 'bold') prefix = suffix = '**';
  else {
    prefix = start > 0 && value[start - 1] !== '\n' ? '\n' : '';
    suffix = end < value.length && value[end] !== '\n' ? '\n' : '';
    if (format === 'code') {
      const runs = Array.from(content.matchAll(/`+/g), (match) => match[0].length);
      const fence = '`'.repeat(Math.max(2, ...runs) + 1);
      prefix += fence + '\n';
      suffix = '\n' + fence + suffix;
    } else if (format === 'heading') prefix += '## ';
    else {
      prefix += '- ';
      content = content.replaceAll('\n', '\n- ');
    }
  }
  return {
    text: value.slice(0, start) + prefix + content + suffix + value.slice(end),
    start: start + prefix.length,
    end: start + prefix.length + content.length,
  };
}
