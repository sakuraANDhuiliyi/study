import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatWeeklyReport,
  reportWindow,
  weeklyReportQuery,
  type ReportBucket,
} from '../apps/api/src/analytics/weekly-report';

test('北京时间跨年周界使用左闭右开区间，偏移仅接受明确整数', () => {
  const before = reportWindow(new Date('2025-12-28T15:59:59.999Z'), 0);
  const after = reportWindow(new Date('2025-12-28T16:00:00.000Z'), 0);
  assert.equal(before.end.toISOString(), after.start.toISOString());
  assert.deepEqual(after.period, { startDate: '2025-12-29', endDate: '2026-01-04' });
  assert.deepEqual(before.period, after.previousPeriod);
  assert.deepEqual(weeklyReportQuery.parse({}), { weekOffset: 0 });
  assert.equal(weeklyReportQuery.parse({ weekOffset: '-12' }).weekOffset, -12);
  for (const weekOffset of ['1', '-13', '-01', '-0', '', '0.0', 'NaN', ['-1', '0']])
    assert.equal(weeklyReportQuery.safeParse({ weekOffset }).success, false);
  assert.equal(weeklyReportQuery.safeParse({ userId: 'another-user' }).success, false);
});

test('周汇总保留无样本、零分、百分点与不足一分钟的专注；活动不重复计入首次通过或成绩', () => {
  const window = reportWindow(new Date('2026-01-01T00:00:00Z'), 0);
  const row = (
    kind: ReportBucket['kind'],
    quantity: number,
    total: number,
    samples: number,
    current = true,
    date: string | null = null,
  ) => ({ kind, quantity, total, samples, current, date });
  const rows = [
    row('focus', 2, 61, 2),
    row('focus', 1, 125, 1, false),
    row('practice', 3, 1, 2),
    row('practice', 3, 1, 3, false),
    row('grade', 1, 0, 1),
    row('solved', 1, 0, 0, true, window.dates[0]),
    row('algorithm', 2, 0, 0, true, window.dates[0]),
    row('focus', 2, 61, 2, true, window.dates[0]),
  ];
  const report = formatWeeklyReport(rows, window, 0, true, true, 3, 0);
  assert.deepEqual(report.metrics.focusMinutes, { value: 1, previous: 2, delta: -1 });
  assert.deepEqual(report.metrics.practiceAccuracy, { value: 50, previous: 33.3, delta: 16.7 });
  assert.deepEqual(report.metrics.averageScore, { value: 0, previous: null, delta: null });
  assert.equal(report.days.length, 7);
  assert.equal(report.days[0].activities, 4);
  assert.equal(report.days[0].focusMinutes, 1);
  assert.equal(report.days[6].activities, 0);
  assert.deepEqual(
    report.suggestions.map((s) => s.targetPath),
    ['/practice?tab=mistakes'],
  );
  const personal = formatWeeklyReport([], window, 0, false, false, 0, 0);
  assert.deepEqual(personal.metrics.newlySolved, { value: null, previous: null, delta: null });
  assert.equal(personal.metrics.completedLessons.value, null);
  assert.equal(personal.metrics.standaloneNotes.value, 0);
  assert.deepEqual(personal.suggestions, []);
});
