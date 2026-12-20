import { z } from 'zod';

const DAY = 86_400_000;
const BEIJING_OFFSET = 8 * 3_600_000;
export const weeklyReportQuery = z.strictObject({
  weekOffset: z
    .string()
    .regex(/^(?:0|-[1-9]|-1[0-2])$/)
    .default('0')
    .transform(Number),
});

function dateLabel(instant: number) {
  return new Date(instant + BEIJING_OFFSET).toISOString().slice(0, 10);
}

export function reportWindow(now: Date, weekOffset: number) {
  const localDay = new Date(dateLabel(now.getTime()) + 'T00:00:00Z');
  const daysSinceMonday = (localDay.getUTCDay() + 6) % 7;
  const monday = localDay.getTime() - BEIJING_OFFSET + (weekOffset * 7 - daysSinceMonday) * DAY;
  const period = (start: number) => ({ startDate: dateLabel(start), endDate: dateLabel(start + 6 * DAY) });
  return {
    previousStart: new Date(monday - 7 * DAY),
    start: new Date(monday),
    end: new Date(monday + 7 * DAY),
    period: period(monday),
    previousPeriod: period(monday - 7 * DAY),
    dates: Array.from({ length: 7 }, (_, i) => dateLabel(monday + i * DAY)),
  };
}

type Kind =
  | 'focus'
  | 'algorithm'
  | 'solved'
  | 'standalone'
  | 'practice'
  | 'lessonNote'
  | 'lesson'
  | 'grade'
  | 'assignment'
  | 'exam';
export type ReportBucket = {
  current: boolean;
  date: string | null;
  kind: Kind;
  quantity: number;
  total: number;
  samples: number;
};
const round = (n: number) => Math.round(n * 10) / 10;
const comparison = (value: number | null, previous: number | null) => ({
  value,
  previous,
  delta: value === null || previous === null ? null : round(value - previous),
});

export function formatWeeklyReport(
  rows: ReportBucket[],
  window: ReturnType<typeof reportWindow>,
  weekOffset: number,
  institution: boolean,
  practice: boolean,
  mistakes: number,
  tasks: number,
) {
  const totals = rows.filter((row) => row.date === null);
  const metric = (
    kind: Kind,
    measure: 'count' | 'minutes' | 'average' | 'accuracy' = 'count',
    enabled = true,
  ) => {
    const value = (current: boolean) => {
      if (!enabled) return null;
      const row = totals.find((r) => r.current === current && r.kind === kind);
      if (measure === 'count') return row?.quantity ?? 0;
      if (measure === 'minutes') return Math.floor((row?.total ?? 0) / 60);
      if (!row?.samples) return null;
      return round((row.total * (measure === 'accuracy' ? 100 : 1)) / row.samples);
    };
    return comparison(value(true), value(false));
  };
  return {
    weekOffset,
    accountMode: institution ? 'ORGANIZATION' : 'PERSONAL',
    period: window.period,
    previousPeriod: window.previousPeriod,
    metrics: {
      focusMinutes: metric('focus', 'minutes'),
      focusSessions: metric('focus'),
      algorithmSubmissions: metric('algorithm', 'count', practice),
      newlySolved: metric('solved', 'count', practice),
      standaloneNotes: metric('standalone'),
      practiceQuestions: metric('practice', 'count', institution && practice),
      practiceAccuracy: metric('practice', 'accuracy', institution && practice),
      lessonNotes: metric('lessonNote', 'count', institution),
      completedLessons: metric('lesson', 'count', institution),
      averageScore: metric('grade', 'average', institution),
      completedAssignments: metric('assignment', 'count', institution),
      completedExams: metric('exam', 'count', institution),
    },
    days: window.dates.map((date) => {
      const day = rows.filter((row) => row.date === date);
      return {
        date,
        focusMinutes: Math.floor((day.find((row) => row.kind === 'focus')?.total ?? 0) / 60),
        activities: day.reduce(
          (count, row) => count + (row.kind === 'grade' || row.kind === 'solved' ? 0 : row.quantity),
          0,
        ),
      };
    }),
    suggestions: [
      ...(mistakes
        ? [{ text: `错题本中还有 ${mistakes} 道待巩固的错题，可选一道重新练习。`, targetPath: '/practice?tab=mistakes' }]
        : []),
      ...(tasks
        ? [{ text: `学习日历中还有 ${tasks} 项个人待办未完成，可安排下一次学习。`, targetPath: '/planner' }]
        : []),
    ],
  };
}
