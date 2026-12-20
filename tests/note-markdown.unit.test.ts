import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NoteMarkdown } from '../apps/web/src/components/notes/Markdown';
import { formatSelection } from '../apps/web/src/components/notes/format-selection';
import {
  markdownFilename,
  notebookMarkdown,
  noteMarkdown,
} from '../apps/web/src/components/notes/markdown-export';

const render = (body: string) => renderToStaticMarkup(createElement(NoteMarkdown, { body }));

test('笔记按行解析标题、强调、段落、列表、引用及围栏代码，不丢缩进', () => {
  const html = render(
    '# 一\r\n## 二\n### 三\n\n**重点** 和 *说明* 与 `inline`\n\n- 甲\n- 乙\n\n2. 第二\n3. 第三\n> 引用\n---\n````ts\n  let x = 1;\n```\n````',
  );
  for (const tag of [
    '<h1>一</h1>',
    '<h2>二</h2>',
    '<h3>三</h3>',
    '<strong>重点</strong>',
    '<em>说明</em>',
    '<code>inline</code>',
    '<ul><li>甲</li><li>乙</li></ul>',
    '<ol start="2">',
    '<blockquote>引用</blockquote>',
    '<hr',
    '<span>ts</span>',
    'aria-label="复制代码"',
    '<pre><code>  let x = 1;\n```</code></pre>',
  ])
    assert.ok(html.includes(tag), tag);
});

test('笔记只生成安全的网页链接；标签、属性和代码始终是文本', () => {
  const html = render(
    '<img src=x onerror="test">\n\n[网址](https://example.org/read) [二](http://example.org/)\n[禁用](JaVaScRiPt:example) [禁用](data:text/html,example) [禁用](//example.org) [坏](java\tscript:example)\n\n```html\n<script>example</script>\n```',
  );
  assert.equal((html.match(/<a /g) ?? []).length, 2);
  assert.ok(html.includes('href="https://example.org/read"'));
  assert.ok(html.includes('rel="noopener noreferrer"'));
  assert.ok(html.includes('&lt;img src=x onerror='));
  assert.ok(html.includes('&lt;script&gt;example&lt;/script&gt;'));
  assert.doesNotMatch(html, /<img\b|<script\b|href="(?:javascript:|data:|\/\/)/i);
});

test('格式栏保留选区并在含反引号的代码旁选择足够长的围栏', () => {
  const value = '前缀\n```\n尾部';
  const { text, start, end } = formatSelection(value, 3, 6, 'code');
  assert.equal(text, '前缀\n````\n```\n````\n尾部');
  assert.equal(text.slice(start, end), '```');
  assert.equal(formatSelection('甲\n乙', 0, 3, 'list').text, '- 甲\n- 乙');
  assert.equal(formatSelection('文字', 0, 2, 'bold').text, '**文字**');
});

test('导出保留完整正文、分类、时间；特殊标题不能脱离元数据或路径', () => {
  const note = {
    title: '考/题"\n---\n分类',
    category: '错:题',
    updatedAt: '2026-11-24T15:00:00Z',
    body: '**原文**\n\n```sql\n  SELECT 1;\n```',
  };
  const single = noteMarkdown(note);
  assert.ok(single.startsWith('---\ntitle: ' + JSON.stringify(note.title) + '\ncategory: "错:题"\n'));
  assert.ok(single.endsWith(note.body + '\n'));
  assert.ok(single.includes(note.updatedAt));
  assert.equal(markdownFilename('.../提问:结果?'), '-提问-结果-.md');
  assert.equal(markdownFilename('...'), '学习笔记.md');
  const batch = notebookMarkdown([note, { ...note, source: 'lesson', courseTitle: '数据库' }]);
  assert.ok(batch.includes('课程：数据库'));
  assert.equal(batch.split(note.body).length, 3);
});
