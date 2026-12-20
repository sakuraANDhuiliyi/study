import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaffScoreDistribution } from '../apps/web/src/components/analytics/StaffPerformance';
import { staffPerformance } from '../apps/api/src/analytics/staff-performance';
import { comparisonFields } from '../apps/web/src/components/analytics/staff-performance-fields';

const member = { courseId: 'a', userId: 'u' };
const scope = {
  courses: [
    { id: 'a', title: '数据库' },
    { id: 'b', title: '算法' },
  ],
  classes: [
    { id: '1', name: '一班' },
    { id: '2', name: '二班' },
  ],
  enrollments: [member, { courseId: 'b', userId: 'u' }],
  classMembers: [{ userId: 'u', classId: '1' }],
  courseClasses: [
    { courseId: 'a', classId: '1' },
    { courseId: 'b', classId: '2' },
  ],
  lessons: [
    { id: 'l', courseId: 'a' },
    { id: 'x', courseId: 'b' },
  ],
  progress: [
    { ...member, lessonId: 'l', completed: true },
    { ...member, lessonId: 'x', completed: true },
  ],
};

test('按未取整的百分制成绩分五档，零分、各分段端点及非百分制输入独立处理', () => {
  const result = staffPerformance({
    ...scope,
    scores: [0, 59.99, 60, 69.99, 70, 79.99, 80, 89.99, 90, 100, NaN, -1, 101].map((score) => ({
      ...member,
      score,
    })),
    practice: [null, true, false, true].map((correct) => ({ session: member, correct })),
  });
  assert.deepEqual(
    result.scoreBands.map((v) => [v.count, v.share]),
    Array.from({ length: 5 }, () => [2, 20]),
  );
  const row = result.classComparison[0];
  assert.equal(row.scoreCount, 10);
  assert.equal(row.studentCount, 1);
  assert.equal(row.passRate, 80);
  assert.equal(row.excellentRate, 20);
  assert.equal(row.practiceAccuracy, 66.7);
  assert.equal(row.completed, 1);
  assert.equal(row.total, 1);
  assert.equal(result.classComparison[1].studentCount, 0);
  assert.equal(result.courseComparison[1].studentCount, 1);
});

test('班级标记只汇总其绑定的课程与有效成员，同一学生跨课程去重，零分母为空', () => {
  const second = { courseId: 'b', userId: 'u' };
  const result = staffPerformance({
    ...scope,
    courseClasses: [...scope.courseClasses, { courseId: 'b', classId: '1' }],
    scores: [
      { ...second, score: 55 },
      { courseId: 'a', userId: '未选课', score: 100 },
    ],
    practice: [{ session: member, correct: null }],
  });
  assert.equal(result.classComparison[0].studentCount, 1);
  assert.equal(result.classComparison[0].scoreCount, 1);
  assert.equal(result.classComparison[0].averageScore, 55);
  assert.equal(result.classComparison[0].total, 2);
  assert.equal(result.classComparison[1].averageScore, null);
  const empty = staffPerformance({ ...scope, scores: [], practice: [] });
  assert.ok(empty.scoreBands.every((v) => v.count === 0 && v.share === null));
});
test('桌面表与手机卡片共用人数、有效份数和单位，真实零值与无样本清晰区分', () => {
  const report = staffPerformance({ ...scope, scores: [{ ...member, score: 0 }], practice: [] });
  assert.deepEqual(comparisonFields(report.courseComparison[0]), [
    ['覆盖人数', '1 人'],
    ['有效成绩', '1 份'],
    ['平均分', '0 分'],
    ['及格率', '0%'],
    ['优秀率', '0%'],
    ['练习正确率', '数据不足'],
  ]);
  assert.deepEqual(
    comparisonFields(report.courseComparison[1]).map((x) => x[1]),
    ['1 人', '0 份', '数据不足', '数据不足', '数据不足', '数据不足'],
  );
});

test('教师分布组件在无成绩和单个满分时都渲染五个可读分段、真实份数、占比与基线', () => {
  const render = (scores: { courseId: string; userId: string; score: number }[]) =>
    renderToStaticMarkup(
      createElement(StaffScoreDistribution, {
        bands: staffPerformance({ ...scope, scores, practice: [] }).scoreBands,
      }),
    );
  const empty = render([]);
  assert.match(empty, /当前范围暂无已发布有效成绩/);
  assert.equal(empty.match(/<li>/g)?.length, 5);
  for (const name of ['待提升', '及格', '中等', '良好', '优秀']) assert.ok(empty.includes(name));
  assert.equal(empty.match(/<strong>0 份<\/strong> · —/g)?.length, 5);
  assert.equal(empty.match(/class="analytics-zero-marker"/g)?.length, 5);
  const one = render([{ ...member, score: 100 }]);
  assert.equal(one.match(/<li>/g)?.length, 5);
  assert.equal(one.match(/<strong>0 份<\/strong> · 0%/g)?.length, 4);
  assert.match(
    one,
    /<b>优秀<\/b><small>90 至 100 分<\/small>.*?style="width:100%".*?<strong>1 份<\/strong> · 100%/,
  );
});
