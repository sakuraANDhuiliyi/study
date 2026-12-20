import { test } from 'node:test';
import assert from 'node:assert/strict';
import { examWindow } from '../apps/api/src/assessment/exam-window';
import { canSelectMistake, selectMistakePage } from '../apps/web/src/pages/assessments/mistake-selection';

test('考试窗口按开始、入场和结束的精确时间区分状态，并采用个人延时', () => {
  const t = (minutes: number) => new Date(Date.UTC(2026, 0, 1, 9, minutes));
  const exam = { status: 'published', startsAt: t(0), entryClosesAt: t(15), endsAt: t(30) };
  assert.deepEqual(
    [-1, 0, 15, 30].map((n) => examWindow(exam, t(n))),
    ['upcoming', 'open', 'entryClosed', 'ended'],
  );
  assert.equal(examWindow(exam, t(30), t(60)), 'open');
  assert.equal(examWindow(exam, t(60), t(60)), 'ended');
  assert.equal(examWindow({ ...exam, status: 'cancelled' }, t(1), t(60)), 'cancelled');
  assert.equal(examWindow({ ...exam, status: 'draft' }, t(60)), 'draft');
});

test('全选跨页保留已选项，跳过无对照、关闭和重复错题，并遵循服务器上限', () => {
  const item = (id: string) => ({ id, available: true, question: { stem: id } });
  const existing = { first: item('first') };
  const closed = { ...item('closed'), available: false },
    sealed = { ...item('sealed'), review: null };
  assert.equal(canSelectMistake(closed), false);
  assert.equal(canSelectMistake(sealed), false);
  const selection = selectMistakePage(
    existing,
    [closed, sealed, item('first'), item('next'), item('over')],
    2,
  );
  assert.deepEqual(Object.keys(selection), ['first', 'next']);
  assert.deepEqual(Object.keys(existing), ['first']);
  assert.deepEqual(selectMistakePage({}, [item('none')], 0), {});
});
