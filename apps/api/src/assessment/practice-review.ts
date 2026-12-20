import { Prisma } from '@prisma/client';
import type { Actor } from '../auth/auth.guard';
import type { PrismaService } from '../common/prisma.service';

type Comparison = {
  id: string;
  stem: string;
  studentAnswer: Prisma.JsonValue;
  correctAnswer: Prisma.JsonValue;
  explanation: string | null;
  knowledgePoints: string[] | null;
};

// Read the student's own latest incorrect practice snapshot. Resolve its visibility and exact
// question version in the same database statement as the two answer values.
export async function practiceComparisons(db: PrismaService, actor: Actor, mistakeIds: string[]) {
  if (actor.role !== 'STUDENT' || !mistakeIds.length) return new Map<string, Comparison>();
  const rows = await db.$queryRaw<Comparison[]>`
    SELECT m.id, item->>'stem' AS stem, wrong.value AS "studentAnswer", item->'answer' AS "correctAnswer",
           CASE WHEN visibility.explanations THEN item->>'explanation' END AS explanation, item->'knowledgePoints' AS "knowledgePoints"
    FROM "MistakeRecord" m
    JOIN "Question" q ON q.id = m."questionId" AND q."courseId" = m."courseId"
    JOIN "Course" c ON c.id = m."courseId" AND c."organizationId" = q."organizationId"
    JOIN "Enrollment" e ON e."courseId" = c.id AND e."userId" = m."userId" AND e.active
    JOIN LATERAL (
      SELECT a.value, a."questionVersionId", s.snapshot
      FROM "PracticeAnswer" a
      JOIN "PracticeSession" s ON s.id = a."sessionId"
      WHERE a."questionId" = q.id AND a.correct = false AND s."userId" = m."userId"
        AND s."courseId" = c.id AND s."organizationId" = q."organizationId"
      ORDER BY a."answeredAt" DESC, a.id DESC LIMIT 1
    ) wrong ON true
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(wrong.snapshot) = 'array' THEN wrong.snapshot ELSE '[]'::jsonb END
    ) item
    JOIN LATERAL (
      SELECT
        COALESCE(bool_and(exam."answerReleaseAt" IS NOT NULL AND exam."answerReleaseAt" <= CURRENT_TIMESTAMP), true) AS answers,
        COALESCE(bool_and(exam."explanationReleaseAt" IS NOT NULL AND exam."explanationReleaseAt" <= CURRENT_TIMESTAMP), true) AS explanations
      FROM "ExamPaperItem" p
      JOIN "ExamPaperSnapshot" paper ON paper.id = p."snapshotId"
      JOIN "Exam" exam ON exam.id = paper."examId"
      WHERE p."questionId" = q.id AND exam.status <> 'draft'
    ) visibility ON visibility.answers
    WHERE m.id IN (${Prisma.join(mistakeIds)}) AND m."userId" = ${actor.id}
      AND q.active AND q."practiceEnabled" AND q."organizationId" = ${actor.organizationId}
      AND c.status IN ('PUBLISHED', 'ARCHIVED')
      AND item->>'id' = wrong."questionVersionId" AND item->>'questionId' = q.id AND item ? 'answer'`;
  return new Map(rows.map((row) => [row.id, row]));
}
