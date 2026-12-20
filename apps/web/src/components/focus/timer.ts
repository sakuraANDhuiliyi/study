export const focusCategories = ['课程学习', '算法练习', '作业实验', '复习整理', '自由专注'] as const;
export type FocusCategory = (typeof focusCategories)[number];
export type FocusMode = 'FOCUS' | 'SHORT_BREAK' | 'LONG_BREAK';
export type FocusStatus = 'COMPLETED' | 'ABANDONED';
export type FocusPlan = {
  title: string;
  plannedMinutes: number;
  category: FocusCategory | null;
  mode: FocusMode;
};
type Base = FocusPlan & { startedAt: number; elapsedMs: number };
export type Timer = Base &
  (
    | { phase: 'running'; resumedAt: number }
    | { phase: 'paused' }
    | { phase: 'review'; endedAt: number; status: FocusStatus; reflection: string; locked: boolean }
  );

export type ReviewTimer = Extract<Timer, { phase: 'review' }>;
export const durationMs = (plan: FocusPlan) => plan.plannedMinutes * 60000;
export function elapsed(timer: Timer, now: number) {
  const active = timer.phase === 'running' ? Math.max(0, now - timer.resumedAt) : 0;
  return Math.min(durationMs(timer), timer.elapsedMs + active);
}
export function remaining(timer: Timer, now: number) {
  return Math.ceil((durationMs(timer) - elapsed(timer, now)) / 1000);
}
export function clockText(seconds: number) {
  return (
    Math.floor(seconds / 60)
      .toString()
      .padStart(2, '0') +
    ':' +
    (seconds % 60).toString().padStart(2, '0')
  );
}
export function startTimer(plan: FocusPlan, now: number): Timer {
  return {
    ...plan,
    title: plan.title.trim(),
    startedAt: now,
    elapsedMs: 0,
    resumedAt: now,
    phase: 'running',
  };
}
export function settleTimer(timer: Timer, now: number): Timer {
  if (timer.phase !== 'running' || elapsed(timer, now) < durationMs(timer)) return timer;
  const { resumedAt, ...base } = timer;
  return {
    ...base,
    phase: 'review',
    elapsedMs: durationMs(timer),
    endedAt: resumedAt + durationMs(timer) - timer.elapsedMs,
    status: 'COMPLETED',
    reflection: '',
    locked: false,
  };
}
export function togglePause(timer: Timer, now: number): Timer {
  const current = settleTimer(timer, now);
  if (current.phase === 'paused') return { ...current, resumedAt: now, phase: 'running' };
  if (current.phase === 'review') return current;
  const { resumedAt: _anchor, ...base } = current;
  return { ...base, phase: 'paused', elapsedMs: elapsed(current, now) };
}
export function finishTimer(timer: Timer, now: number, status: FocusStatus): Timer | null {
  const current = settleTimer(timer, now);
  if (current.phase === 'review') return current;
  const elapsedMs = elapsed(current, now);
  if (elapsedMs < 1000) return status === 'ABANDONED' ? null : current;
  const { startedAt, mode, plannedMinutes, title, category } = current;
  return {
    startedAt,
    mode,
    plannedMinutes,
    title,
    category,
    phase: 'review',
    elapsedMs,
    endedAt: now,
    status,
    reflection: '',
    locked: false,
  };
}
export function sessionPayload(timer: ReviewTimer) {
  return {
    title: timer.title,
    category: timer.category,
    mode: timer.mode,
    plannedMinutes: timer.plannedMinutes,
    actualSeconds: Math.floor(timer.elapsedMs / 1000),
    status: timer.status,
    reflection: timer.reflection.trim() || null,
    startedAt: new Date(timer.startedAt).toISOString(),
    endedAt: new Date(timer.endedAt).toISOString(),
  };
}
export function restoreTimer(raw: string | null, now: number): Timer | null {
  if (!raw) return null;
  try {
    const t = JSON.parse(raw);
    const int = (n: unknown, min: number, max: number) =>
      typeof n === 'number' && Number.isSafeInteger(n) && n >= min && n <= max;
    if (
      !t ||
      !['FOCUS', 'SHORT_BREAK', 'LONG_BREAK'].includes(t.mode) ||
      !int(t.startedAt, 1, now) ||
      typeof t.title !== 'string' ||
      !t.title.trim() ||
      t.title.length > 120 ||
      (t.category !== null && !focusCategories.some((c) => c === t.category)) ||
      !int(t.plannedMinutes, 1, 180) ||
      !int(t.elapsedMs, 0, Math.min(durationMs(t), now - t.startedAt))
    )
      return null;
    if (t.phase === 'running' && int(t.resumedAt, t.startedAt + t.elapsedMs, now)) return settleTimer(t, now);
    if (t.phase === 'paused' && t.elapsedMs < durationMs(t)) return t;
    if (
      t.phase === 'review' &&
      t.elapsedMs >= 1000 &&
      int(t.endedAt, t.startedAt + t.elapsedMs, now) &&
      ['COMPLETED', 'ABANDONED'].includes(t.status) &&
      typeof t.reflection === 'string' &&
      t.reflection.length <= 500 &&
      typeof t.locked === 'boolean'
    )
      return t;
    return null;
  } catch {
    return null;
  }
}

export const minuteLabel = (seconds: number, minutes: number) =>
  seconds > 0 && minutes === 0 ? '<1' : String(minutes);
export const durationLabel = (seconds: number) =>
  (seconds >= 60 ? Math.floor(seconds / 60) + ' 分' : '') +
  (seconds % 60 || seconds < 60 ? (seconds >= 60 ? ' ' : '') + (seconds % 60) + ' 秒' : '');
