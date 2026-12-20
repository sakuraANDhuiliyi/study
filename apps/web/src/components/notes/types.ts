export type NoteSource = 'all' | 'lesson' | 'standalone';
type NoteSummary = { id: string; preview: string; pinned: boolean; revision: number; updatedAt: string };
export type NoteRow =
  | (NoteSummary & { source: 'standalone'; title: string; category: string | null })
  | (NoteSummary & {
      source?: 'lesson';
      lessonId: string;
      lessonTitle: string;
      courseId: string;
      courseTitle: string;
    });
export type StandaloneFields = { title: string; body: string; category: string | null; pinned: boolean };
export type StandaloneNote = StandaloneFields & {
  id: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
};
