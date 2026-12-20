import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clockText,
  minuteLabel,
  durationLabel,
  elapsed,
  finishTimer,
  remaining,
  restoreTimer,
  sessionPayload,
  settleTimer,
  startTimer,
  togglePause,
  type FocusPlan,
} from '../apps/web/src/components/focus/timer';
const plan: FocusPlan = { title: '  SQL 复习 ', category: '作业实验', mode: 'FOCUS', plannedMinutes: 1 };
const at = 1735718400000;
const start = () => startTimer(plan, at);

test('用绝对时间恢复后台跨页计时，延迟唤醒时以原定截止时间结算', () => {
  const initial = start();
  assert.equal(initial.title, 'SQL 复习');
  assert.equal(remaining(initial, at + 15999), 45);
  const finished = restoreTimer(JSON.stringify(initial), at + 3600000);
  assert.ok(finished?.phase === 'review');
  assert.equal(finished.endedAt, at + 60000);
  assert.equal(sessionPayload(finished).actualSeconds, 60);
  assert.equal(clockText(180 * 60), '180:00');
});
test('暂停保留分秒，跨刷新和多次恢复不计入停留时间', () => {
  const paused = togglePause(start(), at + 4230);
  const resumed = togglePause(restoreTimer(JSON.stringify(paused), at + 65000)!, at + 65000);
  assert.equal(remaining(paused, at + 65000), 56);
  assert.equal(elapsed(resumed, at + 66000), 5230);
  const finish = settleTimer(resumed, at + 150000);
  assert.ok(finish.phase === 'review');
  assert.equal(finish.endedAt, at + 65000 + 55770);
});
test('起步不足一秒可放弃，提前完成与超时后的放弃按真实有效秒数记录', () => {
  assert.equal(finishTimer(start(), at + 999, 'ABANDONED'), null);
  assert.equal(finishTimer(start(), at + 999, 'COMPLETED')?.phase, 'running');
  const finished = finishTimer(start(), at + 5555, 'COMPLETED');
  assert.ok(finished?.phase === 'review');
  assert.equal(sessionPayload({ ...finished, reflection: '  记下方法  ' }).reflection, '记下方法');
  assert.equal(sessionPayload(finished).actualSeconds, 5);
  const late = finishTimer(start(), at + 70000, 'ABANDONED');
  assert.ok(late?.phase === 'review');
  assert.equal(late.status, 'COMPLETED');
});
test('损坏、负数、未来时间、非法模式或计时超出实际跨度均无法恢复', () => {
  assert.equal(restoreTimer('broken', at), null);
  for (const fields of [
    { elapsedMs: -1 },
    { resumedAt: at + 100000 },
    { startedAt: at + 5000 },
    { mode: 'other' },
    { plannedMinutes: 181 },
    { elapsedMs: 2000, resumedAt: at + 1000 },
    { title: ' ' },
  ]) {
    assert.equal(restoreTimer(JSON.stringify({ ...start(), ...fields }), at + 1000), null);
  }
  assert.equal(
    restoreTimer(
      JSON.stringify({
        ...start(),
        phase: 'review',
        elapsedMs: 1000,
        endedAt: at + 800,
        reflection: '',
        locked: true,
        status: 'COMPLETED',
      }),
      at + 5000,
    ),
    null,
  );
});
test('丢失保存响应后可恢复原始请求时间、复盘及放弃状态，重试同一记录', () => {
  const finished = finishTimer(start(), at + 3780, 'ABANDONED');
  assert.ok(finished?.phase === 'review');
  const snapshot = { ...finished, locked: true };
  const restored = restoreTimer(JSON.stringify(snapshot), at + 180000);
  assert.ok(restored?.phase === 'review');
  assert.deepEqual(sessionPayload(restored), sessionPayload(snapshot));
});

test('统计不足一分钟呈现真实时长，空记录与整分不会误显示', () => {
  assert.equal(minuteLabel(0, 0), '0');
  assert.equal(minuteLabel(14, 0), '<1');
  assert.equal(minuteLabel(120, 2), '2');
  assert.equal(durationLabel(0), '0 秒');
  assert.equal(durationLabel(61), '1 分 1 秒');
  assert.equal(durationLabel(120), '2 分');
});
