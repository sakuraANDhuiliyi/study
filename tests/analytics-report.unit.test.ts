import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { analyticsReportCsv } from '../apps/api/src/analytics/analytics-report-csv';
import { KnowledgeBars, ScoreTrend } from '../apps/web/src/components/analytics/PerformanceCharts';

const report = {
  metrics: [{ label: '平均成绩', value: 0, detail: '百分制；1 个已发布有效成绩' }],
  taskSummary: {
    expectedSubmissions: 1,
    submitted: 0,
    missing: 1,
    late: 0,
    submissionRate: 0,
    lateRate: null,
  },
  scoreTrend: [
    { name: '第一周,"基础"', score: 0, date: new Date('2026-01-01T00:00:00Z'), userId: 'me', pass: false },
  ],
  knowledgePoints: Array.from({ length: 11 }, (_, i) => ({
    name: `知识点 ${i + 1}`,
    accuracy: 0,
    correct: 0,
    total: 1,
    recommendation: '数据不足',
  })),
};

test('分析 CSV 导出真实零值、完整的三部分、UTF-8 BOM 和分页之外的知识点', () => {
  const file = analyticsReportCsv(report, false);
  assert.deepEqual([...Buffer.from(file).subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  const lines = file.slice(1).split('\r\n');
  assert.equal(lines.length, 1 + 1 + 1 + 11);
  assert.match(lines[1], /^"汇总概览","平均成绩","0"/);
  assert.equal(lines[2], '"成绩明细","第一周,""基础""","0","未及格","2026-01-01T00:00:00.000Z","me","",""');
  assert.equal(lines.at(-1), '"知识点掌握度","知识点 11","0%","数据不足","","","0","1"');
  assert.doesNotMatch(file, /应提交作业/);
  const teacher = analyticsReportCsv({ ...report, scoreTrend: [], knowledgePoints: [] }, true);
  assert.match(teacher, /"作业提交率","0%"/);
  assert.match(teacher, /"作业迟交率","数据不足"/);
  assert.match(teacher, /暂无已发布有效成绩/);
  assert.match(teacher, /暂无知识点作答样本/);
});

test('分析 CSV 在首页名称、任务、知识点等文本单元格转义危险前缀并保留内部引号', () => {
  for (const prefix of ['=', '+', '-', '@', '\t', '\r', '\n', '  =']) {
    const value = `${prefix}课程"一"`;
    const file = analyticsReportCsv(
      {
        metrics: [{ label: value, value: 0, detail: '' }],
        scoreTrend: [{ ...report.scoreTrend[0], name: value }],
        knowledgePoints: [{ ...report.knowledgePoints[0], name: value }],
      },
      false,
    );
    const escaped = `"'${prefix}课程""一"""`;
    for (const section of ['汇总概览', '成绩明细', '知识点掌握度'])
      assert.ok(file.includes(`"${section}",${escaped},`));
  }
});

test('单个满分也有居中数据点、可读分数和参考线，多点按任务顺序连接', () => {
  const a = { name: '第 2 周 · SQL 基础测验', score: 100 };
  const html = renderToStaticMarkup(createElement(ScoreTrend, { grades: [a] }));
  assert.match(html, /<circle cx="50%" cy="\d+"[^>]*class="analytics-score-point"/);
  assert.match(html, /<text[^>]*class="analytics-score-value">100 分<\/text>/);
  assert.match(html, /<line[^>]*class="analytics-score-guide"/);
  assert.ok(html.includes(a.name));
  const multi = renderToStaticMarkup(
    createElement(ScoreTrend, { grades: [a, { name: '第二项成绩', score: 0 }] }),
  );
  assert.match(multi, /<line[^>]*x1="25%"[^>]*x2="75%"[^>]*class="analytics-score-segment"/);
  assert.match(multi, /class="analytics-score-value">0 分/);
  assert.equal(multi.match(/class="analytics-score-point"/g)?.length, 2);
});

test('知识点零值基线及非零条形都带完整正确次数和实际样本量', () => {
  const html = renderToStaticMarkup(
    createElement(KnowledgeBars, {
      points: [
        { name: '主键', accuracy: 0, correct: 0, total: 2 },
        { name: '连接', accuracy: 100, correct: 3, total: 3 },
      ],
    }),
  );
  assert.match(html, /主键<\/span><strong>0% \(0\/2\)<\/strong>/);
  assert.match(html, /连接<\/span><strong>100% \(3\/3\)<\/strong>/);
  assert.match(html, /class="analytics-zero-marker"/);
  assert.match(html, /class="analytics-meter-fill" style="width:100%"/);
});
