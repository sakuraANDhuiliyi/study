/** Chapters and lessons are already ordered and scoped to this reader by the course endpoint. */
export function readingPosition<T extends { id: string }>(
  chapters: readonly { lessons: readonly T[] }[],
  requestedId: string | null,
) {
  const lessons = chapters.flatMap((chapter) => chapter.lessons);
  const index = requestedId === null ? 0 : lessons.findIndex((lesson) => lesson.id === requestedId);
  const current = lessons[index];
  return {
    current,
    previous: current ? lessons[index - 1] : undefined,
    next: current ? lessons[index + 1] : undefined,
    number: current ? index + 1 : 0,
    total: lessons.length,
  };
}
