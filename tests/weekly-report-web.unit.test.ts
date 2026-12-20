import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  canReadWeeklyReport,
  weeklyMarkdown,
  weeklyMetricGroups,
  type WeeklyReportData,
} from '../apps/web/src/components/analytics/weekly-report';
import { navigationFor } from '../apps/web/src/components/navigation/catalog';

const zero = { value: 0, previous: 0, delta: 0 };
const none = { value: null, previous: null, delta: null };
const report: WeeklyReportData = {
  accountMode: 'ORGANIZATION',
  weekOffset: 0,
  period: { startDate: '2026-11-23', endDate: '2026-11-29' },
  previousPeriod: { startDate: '2026-11-16', endDate: '2026-11-22' },
  metrics: {
    focusMinutes: { value: 35, previous: 56, delta: -21 },
    focusSessions: zero,
    standaloneNotes: { value: 3, previous: 0, delta: 3 },
    algorithmSubmissions: zero,
    newlySolved: zero,
    lessonNotes: zero,
    completedLessons: zero,
    completedAssignments: zero,
    completedExams: zero,
    practiceQuestions: zero,
    practiceAccuracy: { value: 0, previous: 12.5, delta: -12.5 },
    averageScore: none,
  },
  days: Array.from({ length: 7 }, (_, i) => ({
    date: '2026-11-' + (23 + i),
    focusMinutes: i,
    activities: i + 1,
  })),
  suggestions: [{ text: '日历中有待完成事项。', targetPath: '/planner' }],
};

test('周报展示与 Markdown 导出区分计数、百分比变化、真实零分和缺少样本', () => {
  const md = weeklyMarkdown(report);
  for (const text of [
    '# 学习周报 · 2026-11-23 至 2026-11-29',
    '2026-11-16 至 2026-11-22',
    '专注时长：35 分钟（前一周 56 分钟，−21 分钟）',
    '练习正确率：0%（前一周 12.5%，−12.5 个百分点）',
    '平均成绩：暂无样本（前一周 暂无样本，无可比数据）',
    '独立笔记：3 篇（前一周 0 篇，+3 篇）',
    '2026-11-29（周日）：专注 6 分钟，学习活动 7 次',
    '日历中有待完成事项。',
    '按提交周',
  ])
    assert.ok(md.includes(text), text);
  assert.equal(weeklyMetricGroups(report).flatMap((g) => g.items).length, 12);
});

test('个人空间或关闭练习功能时，页面和导出均遵循同样的可见范围', () => {
  const personal = { ...report, accountMode: 'PERSONAL' as const };
  assert.deepEqual(
    weeklyMetricGroups(personal).map((g) => g.title),
    ['学习投入', '算法练习'],
  );
  assert.doesNotMatch(weeklyMarkdown(personal), /课程学习|平均成绩|完成课时/);
  const disabled = {
    ...report,
    metrics: {
      ...report.metrics,
      algorithmSubmissions: none,
      newlySolved: none,
      practiceQuestions: none,
      practiceAccuracy: none,
    },
    suggestions: [],
  };
  assert.doesNotMatch(weeklyMarkdown(disabled), /算法练习|练习正确率|练习作答/);
  assert.match(weeklyMarkdown(disabled), /当前没有待跟进事项/);
});

test('个人周报仅面向具有学习权限的学生，机构另外需要课程读取权限', () => {
  const student = { role: 'STUDENT', accountMode: 'PERSONAL' as const, permissions: ['learning.use'] };
  assert.ok(canReadWeeklyReport(student));
  assert.ok(!canReadWeeklyReport({ ...student, accountMode: 'ORGANIZATION' }));
  assert.ok(
    canReadWeeklyReport({
      ...student,
      accountMode: 'ORGANIZATION',
      permissions: ['learning.use', 'course.read'],
    }),
  );
  for (const surface of ['commands', 'sidebar'] as const) {
    const entry = (user: typeof student) =>
      navigationFor(user, surface)
        .flatMap((g) => g.items)
        .find((i) => i.path === '/analytics');
    assert.equal(entry(student)?.title, '学习周报');
    for (const u of [
      { ...student, permissions: [] },
      { ...student, role: 'TEACHER' },
      { ...student, role: 'ADMIN' },
    ]) {
      assert.ok(!canReadWeeklyReport(u));
      assert.equal(entry(u), undefined);
    }
  }
});
