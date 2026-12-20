import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  mistakeBookMarkdown,
  mistakeNoteDraft,
  type MistakeMaterial,
} from '../apps/web/src/pages/assessments/mistake-markdown';
import { standaloneCreate } from '../apps/api/src/notes/standalone.schemas';

const item: MistakeMaterial = {
  id: 'mine',
  courseTitle: '算法基础',
  question: { stem: '更新后的题目', knowledgePoints: ['新知识点'] },
  review: {
    stem: '<p>原始题目</p>',
    knowledgePoints: ['排序'],
    studentAnswer: 'B',
    correctAnswer: 'A',
    explanation: '原始解析',
  },
};

test('错题草稿和汇总使用明确获准的固定版本与作答，保留安全的答题值', () => {
  const draft = mistakeNoteDraft(item);
  assert.equal(draft.title, '错题复盘 · 原始题目');
  assert.equal(draft.category, '错题整理');
  assert.equal(draft.pinned, false);
  for (const text of [draft.body, mistakeBookMarkdown([item])]) {
    for (const expected of ['算法基础', '排序', '原始题目', '我的作答\n\nB', '正确答案\n\nA', '原始解析'])
      assert.ok(text.includes(expected));
    assert.ok(!text.includes('更新后的题目') && !text.includes('新知识点'));
  }
  assert.ok(draft.body.endsWith('### 我的错因总结\n\n'));
  assert.ok(
    mistakeNoteDraft({
      ...item,
      review: { ...item.review!, studentAnswer: false, correctAnswer: 0 },
    }).body.includes('false\n\n正确答案\n\n0'),
  );
});

test('封闭考试或停用题目只导出公开题面及元数据，忽略附加的答案字段', () => {
  const unexpected = {
    answer: 'SEALED-ANSWER',
    explanation: 'SEALED-EXPLANATION',
    studentAnswer: 'SEALED-RESPONSE',
  };
  const hidden = { ...item, review: null, question: { ...item.question!, ...unexpected }, ...unexpected };
  for (const material of [hidden, { ...item, question: null }]) {
    for (const text of [mistakeNoteDraft(material).body, mistakeBookMarkdown([material])]) {
      assert.ok(text.includes('当前没有可查看的作答对照与解析'));
      assert.doesNotMatch(text, /SEALED|正确答案|原始解析|我的作答/);
    }
  }
});

test('超长题面和代码围栏仍能保存为合法独立笔记，汇总保留全文和多个题目', () => {
  const input = 'SELECT 1;\n' + '`'.repeat(12000) + '\n&lt;strong&gt;代码示例&lt;/strong&gt;';
  const long = {
    ...item,
    review: { ...item.review!, stem: input, explanation: input, studentAnswer: input, correctAnswer: input },
  };
  const draft = mistakeNoteDraft(long);
  assert.equal(standaloneCreate.safeParse(draft).success, true);
  assert.ok(draft.body.length < 9500);
  const md = mistakeBookMarkdown([item, long]);
  assert.ok(md.includes('共 2 道错题') && md.includes('## 第 2 题'));
  assert.ok(md.includes('`'.repeat(12001) + 'text\n'));
  assert.ok(md.includes('<strong>代码示例</strong>\n' + '`'.repeat(12001)));
});

test('错题转存与导出保留不等式、泛型和代码缩进，富文本仅取正文', () => {
  const inequality = 'x < y && y > z';
  const code = '  Map<string, List<T>> result;\n  if (x < 3 && y > 0) return result;';
  const rich =
    '<p><strong>大小比较</strong><br />' +
    inequality +
    '</p><pre><code>' +
    '  Map&lt;string, List&lt;T&gt;&gt; result;\n  if (x &lt; 3 &amp;&amp; y &gt; 0) return result;' +
    '</code></pre><p>输出 &lt;p&gt; 与 &#x03B1;，保留 Box&lt;a&gt;。</p>';
  const raw = {
    ...item,
    question: { stem: inequality + '\nList<T> 与 Box<a>', knowledgePoints: [] },
    review: null,
  };
  for (const result of [mistakeNoteDraft(raw).body, mistakeBookMarkdown([raw])]) {
    assert.ok(result.includes(inequality + '\nList<T> 与 Box<a>'));
  }
  const formatted = { ...item, review: { ...item.review!, stem: rich, explanation: rich } };
  for (const result of [mistakeNoteDraft(formatted).body, mistakeBookMarkdown([formatted])]) {
    assert.ok(result.includes(inequality));
    assert.ok(result.includes(code));
    assert.ok(result.includes('输出 <p> 与 α，保留 Box<a>。'));
    assert.ok(!result.includes('<strong>') && !result.includes('<pre>'));
  }
});
