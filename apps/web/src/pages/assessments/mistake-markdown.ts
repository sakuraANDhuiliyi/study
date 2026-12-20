import type { StandaloneFields } from '../../components/notes/types';

export type MistakeMaterial = {
  id: string;
  courseTitle?: string;
  question: { stem: string; knowledgePoints?: string[] } | null;
  review: {
    stem: string;
    knowledgePoints?: string[] | null;
    studentAnswer: unknown;
    correctAnswer: unknown;
    explanation: string | null;
  } | null;
};

// Only remove tags emitted by cleanRichText. Unrecognized angle-bracket text can be
// a comparison or type parameter; keep it literal when building the Markdown.
function questionText(value = '') {
  const closing = new Set(Array.from(value.matchAll(/<\/(\w+)\s*>/gi), (m) => m[1].toLowerCase()));
  const stripped = value.replace(
    /<(\/?)(p|br|strong|em|ul|ol|li|blockquote|code|pre|h2|h3|a|img)(?:\s+[\w:-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>]+))?)*\s*\/?>/gi,
    (tag, end: string, rawName: string) => {
      const name = rawName.toLowerCase();
      if (name === 'br') return '\n';
      if (name === 'img') {
        const alt = /\salt\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
        return alt ? '图片：' + (alt[1] ?? alt[2]) : '（题目图片）';
      }
      if (!end && !closing.has(name)) return tag;
      return ['p', 'li', 'blockquote', 'pre', 'h2', 'h3'].includes(name) ? '\n' : '';
    },
  );
  // Decode after tokenizing so an encoded code sample like &lt;p&gt; remains text.
  const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', nbsp: ' ', quot: '"', apos: "'" };
  return stripped
    .replace(/&(amp|lt|gt|nbsp|quot|apos|#\d+|#x[\da-f]+);/gi, (_, entity: string) => {
      const key = entity.toLowerCase();
      if (key[0] !== '#') return named[key];
      const point = key.startsWith('#x') ? parseInt(key.slice(2), 16) : Number(key.slice(1));
      return point > 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff)
        ? String.fromCodePoint(point)
        : '�';
    })
    .replace(/^\n|\n$/g, '');
}

function clipped(text: string, limit: number) {
  if (text.length <= limit) return text;
  return text.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, '') + '…';
}

// Imported question content is text, including any HTML examples or Markdown delimiters.
function literal(text: string, limit: number) {
  const value = clipped(text.replaceAll('\0', ''), limit);
  if (!/[<>&`*_~[\]#|\\!]|^\s*(?:[-+=]|\d+[.)])(?:\s|$)/m.test(value)) return value;
  function fence(body: string) {
    const runs = body.match(/`+/g) || [];
    const size = runs.reduce((length, run) => Math.max(length, run.length + 1), 3);
    const marker = '`'.repeat(size);
    return marker + 'text\n' + body + '\n' + marker;
  }
  const block = fence(value);
  // Even a line composed entirely of backticks must leave room for both delimiters.
  return block.length <= limit ? block : fence(clipped(value, Math.floor((limit - 12) / 3)));
}

function answerText(value: unknown) {
  if (value == null || value === '') return '未作答';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function sections(row: MistakeMaterial, forEditor: boolean) {
  // Only the server's authorized, exact-version review can supply answer material.
  const review = row.question ? row.review : null;
  const stem = questionText(review?.stem || row.question?.stem) || '此题已停止开放练习';
  const points = review?.knowledgePoints ?? row.question?.knowledgePoints ?? [];
  const field = (text: string, budget: number) => literal(text, forEditor ? budget : Infinity);
  const parts = [
    '所属课程',
    field(row.courseTitle || '课程名称暂不可用', 200),
    '知识点',
    field(points.length ? points.join('、') : '暂未标注', 460),
    '### 题干',
    field(stem, 3200),
  ];
  if (review) {
    parts.push(
      '### 作答对照',
      '我的作答',
      field(answerText(review.studentAnswer), 1050),
      '正确答案',
      field(answerText(review.correctAnswer), 1050),
    );
    if (review.explanation?.trim()) parts.push('### 解析', field(questionText(review.explanation), 2450));
  } else {
    parts.push('当前没有可查看的作答对照与解析。');
  }
  return { stem, parts };
}

export function mistakeNoteDraft(row: MistakeMaterial): StandaloneFields {
  const { stem, parts } = sections(row, true);
  return {
    title: '错题复盘 · ' + clipped(stem.replace(/\s+/g, ' ').replaceAll('\0', '').trim(), 88),
    category: '错题整理',
    body: [...parts, '### 我的错因总结', ''].join('\n\n'),
    pinned: false,
  };
}

export function mistakeBookMarkdown(items: MistakeMaterial[]) {
  const entries = items.map((item, index) =>
    ['## 第 ' + (index + 1) + ' 题', ...sections(item, false).parts].join('\n\n'),
  );
  return ['# 我的错题本', '共 ' + items.length + ' 道错题', ...entries].join('\n\n') + '\n';
}
