import React, { useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';

// This small dialect always emits React elements and text nodes. Only absolute web links are navigable.
function webAddress(text: string) {
  if (!/^https?:\/\//i.test(text) || /[\s\\]/.test(text)) return;
  try {
    return new URL(text).href;
  } catch {
    return;
  }
}

function inline(text: string, depth = 0): ReactNode {
  if (depth >= 4) return text;
  const tokens =
    /(?<!`)(`+)([^`\n]+?)\1|\[([^\[\]\n]+)\]\(([^()\s]+)\)|\*\*([^*\n]+?)\*\*|__([^_\n]+?)__|\*([^*\n]+?)\*|(?<![\w])_([^_\n]+?)_(?![\w])/g;
  const parts: ReactNode[] = [];
  let from = 0;
  for (const match of text.matchAll(tokens)) {
    const at = match.index;
    parts.push(text.slice(from, at));
    const [, ticks, code, label, target, bold, boldAlt, italic, italicAlt] = match;
    if (ticks) parts.push(<code key={at}>{code}</code>);
    else if (label) {
      const href = webAddress(target);
      parts.push(
        href ? (
          <a key={at} href={href} target="_blank" rel="noopener noreferrer">
            {inline(label, depth + 1)}
          </a>
        ) : (
          label
        ),
      );
    } else if (bold || boldAlt) parts.push(<strong key={at}>{inline(bold || boldAlt, depth + 1)}</strong>);
    else parts.push(<em key={at}>{inline(italic || italicAlt, depth + 1)}</em>);
    from = at + match[0].length;
  }
  parts.push(text.slice(from));
  return parts;
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [result, setResult] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setResult('已复制');
    } catch {
      setResult('请选中代码后复制');
    }
  }
  return (
    <div className="note-md-code">
      <div className="note-md-code-bar">
        <span>{language || '代码'}</span>
        <button type="button" onClick={copy} aria-label="复制代码">
          {result === '已复制' ? <Check size={14} /> : <Copy size={14} />}
          <span role="status">{result || '复制代码'}</span>
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  );
}

const fence = /^ {0,3}(`{3,})([^`]*)$/;
const heading = /^ {0,3}(#{1,3})\s+(.*)$/;
const quote = /^ {0,3}> ?(.*)$/;
const bullet = /^ {0,3}[-+*]\s+(.+)$/;
const ordered = /^ {0,3}(\d{1,9})[.)]\s+(.+)$/;
const rule = /^ {0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/;

export function NoteMarkdown({ body }: { body: string }) {
  const lines = body.replace(/\r\n?/g, '\n').split('\n');
  const children: ReactNode[] = [];
  for (let i = 0; i < lines.length;) {
    const start = i;
    const line = lines[i++];
    if (!line.trim()) continue;
    const opening = line.match(fence);
    const title = line.match(heading);
    if (opening) {
      const code: string[] = [];
      while (i < lines.length) {
        const closing = lines[i++].match(fence);
        if (closing && closing[1].length >= opening[1].length && !closing[2].trim()) break;
        code.push(lines[i - 1]);
      }
      const value = code.join('\n');
      children.push(<CodeBlock key={start + ':' + value} language={opening[2].trim()} code={value} />);
    } else if (title) {
      const Tag = (['h1', 'h2', 'h3'] as const)[title[1].length - 1];
      children.push(<Tag key={start}>{inline(title[2])}</Tag>);
    } else if (rule.test(line)) children.push(<hr key={start} />);
    else if (quote.test(line)) {
      const text = [line.replace(quote, '$1')];
      while (i < lines.length && quote.test(lines[i])) text.push(lines[i++].replace(quote, '$1'));
      children.push(<blockquote key={start}>{inline(text.join('\n'))}</blockquote>);
    } else if (ordered.test(line) || bullet.test(line)) {
      const number = line.match(ordered);
      const pattern = number ? ordered : bullet;
      const items = [line];
      while (i < lines.length && pattern.test(lines[i])) items.push(lines[i++]);
      const entries = items.map((entry, n) => (
        <li key={n}>{inline(entry.replace(pattern, number ? '$2' : '$1'))}</li>
      ));
      children.push(
        number ? (
          <ol key={start} start={Number(number[1])}>
            {entries}
          </ol>
        ) : (
          <ul key={start}>{entries}</ul>
        ),
      );
    } else {
      const text = [line];
      while (
        i < lines.length &&
        lines[i].trim() &&
        ![heading, quote, rule, bullet, ordered, fence].some((pattern) => pattern.test(lines[i]))
      )
        text.push(lines[i++]);
      children.push(<p key={start}>{inline(text.join('\n'))}</p>);
    }
  }
  return (
    <article className="note-markdown" aria-label="Markdown 预览">
      {children}
    </article>
  );
}
