export type ExportNote = {
  title: string;
  category?: string | null;
  updatedAt: string;
  body: string;
  courseTitle?: string | null;
  source?: 'standalone' | 'lesson';
};

function metadata(value: string) {
  return value
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/([\\`*_[\]<>!#|])/g, '\\$1');
}

export function markdownFilename(title: string) {
  const clean = Array.from(title.normalize('NFC'))
    .filter((ch) => ch.charCodeAt(0) >= 32 && ch.charCodeAt(0) !== 127)
    .join('')
    .replace(/[<>:"/\\|?*]/g, '-')
    .replace(/^\.+|[ .]+$/g, '')
    .trim();
  return (
    Array.from(clean || '学习笔记')
      .slice(0, 90)
      .join('') + '.md'
  );
}

export function noteMarkdown(note: ExportNote) {
  const header = [
    '---',
    'title: ' + JSON.stringify(note.title),
    'category: ' + JSON.stringify(note.category ?? ''),
    'updatedAt: ' + JSON.stringify(note.updatedAt),
    '---',
  ].join('\n');
  return header + '\n\n# ' + metadata(note.title) + '\n\n' + note.body + '\n';
}

export function notebookMarkdown(notes: ExportNote[]) {
  const sections = notes.map((note) =>
    [
      '## ' + metadata(note.title),
      [
        note.source === 'lesson' ? '课时笔记' : '独立笔记',
        note.courseTitle && '课程：' + metadata(note.courseTitle),
        note.category && '分类：' + metadata(note.category),
        '更新于 ' + metadata(note.updatedAt),
      ]
        .filter(Boolean)
        .join(' · '),
      note.body,
    ].join('\n\n'),
  );
  return '# 我的学习笔记\n\n' + sections.join('\n\n---\n\n') + '\n';
}

export function downloadMarkdown(filename: string, markdown: string) {
  const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
