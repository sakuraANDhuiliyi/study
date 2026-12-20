import type { Prisma } from '@prisma/client';

export const examWindows = ['draft', 'upcoming', 'open', 'entryClosed', 'ended', 'cancelled'] as const;
export type ExamWindow = (typeof examWindows)[number];

export function examWindow(
  exam: { status: string; startsAt: Date; endsAt: Date; entryClosesAt: Date },
  now: Date,
  extension?: Date,
): ExamWindow {
  if (exam.status === 'draft' || exam.status === 'cancelled') return exam.status;
  if (exam.startsAt > now) return 'upcoming';
  if ((extension ?? exam.endsAt) <= now) return 'ended';
  return (extension ?? exam.entryClosesAt) <= now ? 'entryClosed' : 'open';
}

// Apply the same personal entry/deadline window before counting and paginating.
export function examWindowFilter(window: ExamWindow, now: Date, userId?: string): Prisma.ExamWhereInput {
  if (window === 'draft' || window === 'cancelled') return { status: window };
  if (window === 'upcoming') return { status: 'published', startsAt: { gt: now } };
  const regular: Prisma.ExamWhereInput =
    window === 'ended'
      ? { endsAt: { lte: now } }
      : window === 'entryClosed'
        ? { endsAt: { gt: now }, entryClosesAt: { lte: now } }
        : { entryClosesAt: { gt: now } };
  const started = { status: 'published', startsAt: { lte: now } };
  if (!userId) return { ...started, ...regular };
  const normal = { ...regular, extensions: { none: { userId } } };
  if (window === 'entryClosed') return { ...started, ...normal };
  const deadlineAt = window === 'ended' ? { lte: now } : { gt: now };
  return { ...started, OR: [normal, { extensions: { some: { userId, deadlineAt } } }] };
}
