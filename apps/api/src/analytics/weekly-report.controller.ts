import {
  Controller,
  ForbiddenException,
  Get,
  Header,
  Query,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { AuthGuard, CurrentActor, type Actor } from '../auth/auth.guard';
import { AuthService } from '../auth/auth.service';
import { PrismaService } from '../common/prisma.service';
import { formatWeeklyReport, reportWindow, weeklyReportQuery, type ReportBucket } from './weekly-report';

@ApiTags('工作台与学习分析')
@ApiCookieAuth()
@UseGuards(AuthGuard)
@Controller('analytics')
export class WeeklyReportController {
  constructor(private readonly db: PrismaService) {}

  @Get('weekly-report')
  @Header('Cache-Control', 'private, no-store')
  async read(@CurrentActor() actor: Actor, @Query() query: unknown) {
    const { weekOffset } = weeklyReportQuery.parse(query);
    return this.db.$transaction(
      async (tx) => {
        const auth = new AuthService(tx as PrismaService);
        const current = actor.sessionId && (await auth.resolveSessionId(actor.sessionId));
        if (
          !current ||
          current.id !== actor.id ||
          current.organizationId !== actor.organizationId ||
          current.accountMode !== actor.accountMode ||
          current.role !== actor.role ||
          current.csrfToken !== actor.csrfToken
        )
          throw new UnauthorizedException('身份或学习空间已变化，请刷新');
        if (current.role !== 'STUDENT') throw new ForbiddenException('学习周报仅供学生查看本人记录');
        auth.require(current, 'learning.use');
        const institution = current.accountMode === 'ORGANIZATION';
        const courseIds = institution ? await auth.courseIds(current) : [];
        const owner = { organizationId: current.organizationId, userId: current.id };
        const setting = await tx.systemSetting.findUnique({
          where: { organizationId_key: { organizationId: owner.organizationId, key: 'features' } },
          select: { value: true },
        });
        const practice = (setting?.value as { practice?: boolean } | null)?.practice !== false;
        const now = new Date();
        const window = reportWindow(now, weekOffset);
        const rows = await reportEvents(tx, owner, courseIds, practice, now, window);
        const mistakes =
          practice && courseIds.length
            ? await tx.mistakeRecord.count({
                where: { userId: current.id, courseId: { in: courseIds }, mastered: false },
              })
            : 0;
        const tasks = current.permissions.includes('course.read')
          ? await tx.personalTask.count({ where: { ...owner, completedAt: null } })
          : 0;
        return formatWeeklyReport(rows, window, weekOffset, institution, practice, mistakes, tasks);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
}

// Aggregate in PostgreSQL. Only two weekly totals and at most fourteen daily buckets per
// event type leave the database. Serializing content, answers or student identifiers is unnecessary.
function reportEvents(
  tx: Prisma.TransactionClient,
  owner: { organizationId: string; userId: string },
  courses: string[],
  practice: boolean,
  now: Date,
  window: ReturnType<typeof reportWindow>,
) {
  const { organizationId: org, userId: user } = owner;
  const { previousStart: from, start: monday, end } = window;
  const scope = courses.length ? Prisma.join(courses) : Prisma.sql`NULL`;
  return tx.$queryRaw<ReportBucket[]>`
    WITH visible_lessons AS (
      SELECT id, "courseId" FROM "Lesson" WHERE "courseId" IN (${scope}) AND ("opensAt" IS NULL OR "opensAt" <= ${now})
    ), notes AS (
      SELECT id, 'standalone' AS kind, "createdAt", "updatedAt" FROM "StandaloneNote"
      WHERE "organizationId"=${org} AND "userId"=${user}
      UNION ALL
      SELECT n.id, 'lessonNote', n."createdAt", n."updatedAt" FROM "LessonNote" n
      JOIN visible_lessons l ON l.id=n."lessonId" AND l."courseId"=n."courseId"
      WHERE n."organizationId"=${org} AND n."userId"=${user}
    ), formal AS (
      SELECT id, "problemId", status, "createdAt" FROM "AlgorithmSubmission"
      WHERE ${practice} AND "organizationId"=${org} AND "userId"=${user} AND mode='submit' AND NOT "customInput"
        AND "createdAt" < ${end} AND "createdAt" <= ${now}
    ), submissions AS (
      SELECT 'assignment' AS kind, a.id, s.id AS submission, s.version, s."submittedAt" AS moment,
        CASE WHEN s."gradingStatus"='graded' AND s."releasedAt" <= ${now} AND a."totalCents">0 AND s."scoreCents" BETWEEN 0 AND a."totalCents"
          THEN s."scoreCents" * 100.0 / a."totalCents" END AS score
      FROM "AssignmentSubmission" s JOIN "Assignment" a ON a.id=s."assignmentId"
      JOIN "AssignmentAudience" au ON au."assignmentId"=a.id AND au."userId"=${user}
      WHERE s."userId"=${user} AND a."organizationId"=${org} AND a."courseId" IN (${scope})
        AND a.status='published' AND a."opensAt"<=${now} AND s.status='submitted'
        AND NOT EXISTS (SELECT 1 FROM "AssignmentException" e WHERE e."assignmentId"=a.id AND e."userId"=${user} AND e.exempt)
        AND s."submittedAt">=${from} AND s."submittedAt"<${end} AND s."submittedAt"<=${now}
      UNION ALL
      SELECT 'exam', e.id, s.id, s.number, s."submittedAt",
        CASE WHEN s."gradingStatus"='graded' AND s."releaseStatus"='released' AND e."scoreReleaseAt"<=${now} AND e."totalCents">0 AND s."scoreCents" BETWEEN 0 AND e."totalCents"
          THEN s."scoreCents" * 100.0 / e."totalCents" END
      FROM "ExamAttempt" s JOIN "Exam" e ON e.id=s."examId"
      JOIN "ExamAudience" au ON au."examId"=e.id AND au."userId"=${user} AND au.eligible
      WHERE s."userId"=${user} AND e."organizationId"=${org} AND e."courseId" IN (${scope})
        AND e.status='published' AND s.status IN ('submitted','timed_out')
        AND s."submittedAt">=${from} AND s."submittedAt"<${end} AND s."submittedAt"<=${now}
    ), grades AS (
      SELECT DISTINCT ON (kind, id, in_current_week) kind, id, moment, score
      FROM (SELECT *, moment >= ${monday} AS in_current_week FROM submissions WHERE score IS NOT NULL) valid
      ORDER BY kind, id, in_current_week, moment DESC, version DESC, submission DESC
    ), events(kind,id,moment,amount) AS (
      SELECT 'focus', id, "endedAt", "actualSeconds"::numeric FROM "FocusSession"
      WHERE "organizationId"=${org} AND "userId"=${user} AND status='COMPLETED' AND mode='FOCUS'
      UNION ALL SELECT 'algorithm', id, "createdAt", NULL FROM formal
      UNION ALL SELECT 'solved', "problemId", MIN("createdAt"), NULL FROM formal WHERE status='accepted' GROUP BY "problemId"
      UNION ALL SELECT n.kind, n.id, stamp, NULL FROM notes n CROSS JOIN LATERAL (VALUES (n."createdAt"),(n."updatedAt")) d(stamp)
      UNION ALL SELECT n.kind, n.id, a."createdAt", NULL FROM "AuditLog" a JOIN notes n ON n.id=a."resourceId"
        WHERE a."organizationId"=${org} AND a."userId"=${user}
          AND ((n.kind='standalone' AND a."resourceType"='StandaloneNote' AND a.action='note.standalone.update')
            OR (n.kind='lessonNote' AND a."resourceType"='LessonNote' AND a.action='note.lesson.update'))
      UNION ALL SELECT 'practice', a.id, a."answeredAt", a.correct::int FROM "PracticeAnswer" a
        JOIN "PracticeSession" p ON p.id=a."sessionId" WHERE ${practice} AND p."userId"=${user}
          AND p."organizationId"=${org} AND p."courseId" IN (${scope})
      UNION ALL SELECT 'lesson', l.id, a."createdAt", NULL FROM "AuditLog" a JOIN visible_lessons l ON l.id=a."resourceId"
        WHERE a."organizationId"=${org} AND a."userId"=${user} AND a."resourceType"='Lesson' AND a.action IN ('lesson.progress.complete','lesson.progress.completed_snapshot')
      UNION ALL SELECT 'lesson', l.id, p."updatedAt", NULL FROM "LearningProgress" p
        JOIN visible_lessons l ON l.id=p."lessonId" AND l."courseId"=p."courseId"
        WHERE p."userId"=${user} AND p.completed AND NOT EXISTS (
          SELECT 1 FROM "AuditLog" a WHERE a."organizationId"=${org} AND a."userId"=${user}
            AND a."resourceType"='Lesson' AND a."resourceId"=l.id AND a.action IN ('lesson.progress.complete','lesson.progress.completed_snapshot'))
      UNION ALL SELECT kind, id, moment, NULL FROM submissions
      UNION ALL SELECT 'grade', kind || ':' || id, moment, score FROM grades
    ), dated AS (
      SELECT kind, id, amount, moment >= ${monday} AS current,
        to_char(moment AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD') AS date FROM events
      WHERE moment>=${from} AND moment<${end} AND moment<=${now}
    )
    SELECT kind, current, date, COUNT(DISTINCT id)::int AS quantity,
      COALESCE(SUM(amount),0)::float8 AS total, COUNT(amount)::int AS samples
    FROM dated GROUP BY GROUPING SETS ((kind,current,date),(kind,current))`;
}
