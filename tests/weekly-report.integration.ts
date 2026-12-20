import 'dotenv/config';
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { reportWindow } from '../apps/api/src/analytics/weekly-report';

const db = new PrismaClient();
const api = process.env.TEST_API_URL!;
const database = new URL(process.env.DATABASE_URL!);
const local = (host: string) => ['localhost', '127.0.0.1'].includes(host);
assert.ok(
  api?.endsWith('/api') &&
    local(new URL(api).hostname) &&
    local(database.hostname) &&
    /review|test/i.test(database.pathname) &&
    process.env.NODE_ENV !== 'production',
  '仅允许在隔离库和本机 API 上运行',
);
const prefix = 'weekly_' + randomUUID().slice(0, 8);
const origin = process.env.APP_ORIGIN!;
const path = '/analytics/weekly-report';
type Client = { id: string; org: string; cookie: string; csrf: string };
async function call(c: Client | null, url: string, status = 200, method = 'GET', body?: unknown) {
  const response = await fetch(api + url, {
    method,
    headers: {
      origin,
      'content-type': 'application/json',
      ...(c ? { cookie: c.cookie, 'x-csrf-token': c.csrf } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  assert.equal(response.status, status, method + ' ' + url);
  return { data: await response.json(), headers: response.headers };
}
async function login(username: string, register = false): Promise<Client> {
  const { data, headers } = await call(null, register ? '/auth/register' : '/auth/login', 201, 'POST', {
    username,
    password: process.env.DEV_SEED_PASSWORD,
    ...(register ? { name: prefix } : {}),
  });
  return {
    id: data.user.id,
    org: data.user.organizationId,
    csrf: data.csrfToken,
    cookie: headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; '),
  };
}

test('学生学习周报只聚合本人当前授权空间的真实学习记录', { timeout: 90000 }, async (t) => {
  const personal = await login(prefix, true);
  const teacher = await login('teacher');
  const org = teacher.org;
  const user = personal.id;
  const week = reportWindow(new Date(), -1);
  const monday = week.start.getTime();
  const day = 86400000;
  const when = (offset: number) => new Date(monday + offset);
  const owner = (organizationId: string, userId = user) => ({ organizationId, userId });
  const focus = (organizationId: string, offset: number, sec: number, extra = {}) => ({
    ...owner(organizationId),
    title: prefix,
    mode: 'FOCUS',
    plannedMinutes: 25,
    status: 'COMPLETED',
    actualSeconds: sec,
    startedAt: when(offset - sec * 1000),
    endedAt: when(offset),
    ...extra,
  });
  const formal = (offset: number, problemId: string, extra = {}) => ({
    ...owner(personal.org),
    problemId,
    language: 'python',
    mode: 'submit',
    code: '',
    status: 'accepted',
    passed: 1,
    total: 1,
    results: [],
    createdAt: when(offset),
    ...extra,
  });
  const report = async (c: Client) => (await call(c, path + '?weekOffset=-1')).data;
  const assignmentIds: string[] = [];
  const examIds: string[] = [];
  const lessonIds: string[] = [];
  try {
    await t.test('未登录、非学生和查询伪造被拒绝；无数据保留七日零值和样本缺失', async () => {
      await call(null, path, 401);
      await call(teacher, path, 403);
      await call(await login('admin'), path, 403);
      for (const q of [
        'weekOffset=1',
        'weekOffset=-13',
        'weekOffset=',
        'weekOffset=0&weekOffset=-1',
        'userId=u-teacher',
        'organizationId=org-demo',
      ])
        await call(personal, path + '?' + q, 400);
      const { data, headers } = await call(personal, path);
      assert.equal(headers.get('Cache-Control'), 'private, no-store');
      assert.equal(data.weekOffset, 0);
      assert.equal(data.accountMode, 'PERSONAL');
      assert.equal(data.metrics.focusSessions.value, 0);
      assert.equal(data.metrics.practiceQuestions.value, null);
      assert.equal(data.days.length, 7);
      assert.ok(data.days.every((r: { activities: number }) => r.activities === 0));
      assert.deepEqual(data.suggestions, []);
    });

    await t.test('周一零点及周末毫秒边界、跨周首解、正式提交、笔记去重与客观建议', async () => {
      await db.focusSession.createMany({
        data: [
          focus(personal.org, -1, 120),
          focus(personal.org, 0, 59),
          focus(personal.org, 7 * day - 1, 61),
          focus(personal.org, 7 * day, 600),
          focus(personal.org, day, 3600, { status: 'ABANDONED' }),
          focus(personal.org, 2 * day, 300, { mode: 'SHORT_BREAK' }),
          focus(org, 0, 3600),
          focus(personal.org, day, 3600, { userId: teacher.id }),
        ],
      });
      await db.algorithmSubmission.createMany({
        data: [
          formal(-9 * day, 'earlier'),
          formal(0, 'earlier'),
          formal(day, 'new'),
          formal(day + 1, 'new'),
          formal(day + 2, 'not-solved', { status: 'wrong_answer', passed: 0 }),
          formal(day + 3, 'custom', { customInput: true }),
          formal(day + 4, 'run', { mode: 'run' }),
          formal(day + 5, 'foreign', owner(org)),
          formal(day + 6, 'other-user', { userId: teacher.id }),
        ],
      });
      const note = await db.standaloneNote.create({
        data: {
          ...owner(personal.org),
          title: prefix,
          body: 'PRIVATE BODY',
          createdAt: when(-day),
          updatedAt: when(2 * day),
        },
      });
      await db.auditLog.create({
        data: {
          ...owner(personal.org),
          action: 'note.standalone.update',
          resourceType: 'StandaloneNote',
          resourceId: note.id,
          createdAt: when(day),
        },
      });
      await db.personalTask.create({ data: { ...owner(personal.org), title: prefix, dueAt: new Date() } });
      const result = await report(personal);
      assert.deepEqual(result.period, week.period);
      assert.deepEqual(result.metrics.focusSessions, { value: 2, previous: 1, delta: 1 });
      assert.deepEqual(result.metrics.focusMinutes, { value: 2, previous: 2, delta: 0 });
      assert.deepEqual(result.metrics.algorithmSubmissions, { value: 4, previous: 0, delta: 4 });
      assert.equal(result.metrics.newlySolved.value, 1);
      assert.deepEqual(result.metrics.standaloneNotes, { value: 1, previous: 1, delta: 0 });
      assert.equal(result.days[0].activities, 2);
      assert.equal(result.days[1].activities, 4);
      assert.equal(result.days[6].activities, 1);
      assert.equal(result.days[6].focusMinutes, 1);
      assert.deepEqual(
        result.suggestions.map((r: { targetPath: string }) => r.targetPath),
        ['/planner'],
      );
      assert.ok(!JSON.stringify(result).includes('PRIVATE BODY'));
      await db.systemSetting.create({
        data: { organizationId: personal.org, key: 'features', value: { practice: false } },
      });
      const disabled = await report(personal);
      assert.equal(disabled.metrics.algorithmSubmissions.value, null);
      assert.equal(disabled.days[0].activities, 1);
    });

    await t.test(
      '同账号切到机构、课程入学与课时开放、练习正确率、发布有效百分制成绩与课程授权撤回',
      async () => {
        await db.user.update({
          where: { id: user },
          data: { organizationId: org, accountMode: 'ORGANIZATION', authVersion: { increment: 1 } },
        });
        await call(personal, path, 401);
        const school = await login(prefix);
        assert.equal(school.org, org);
        const before = await report(school);
        assert.equal(before.metrics.focusMinutes.value, 60);
        assert.equal(before.metrics.standaloneNotes.value, 0);
        assert.equal(before.metrics.algorithmSubmissions.value, 1);
        assert.deepEqual(before.suggestions, []);
        const course = await db.course.findFirstOrThrow({
          where: { id: 'course-math', organizationId: org, status: 'PUBLISHED' },
        });
        await db.enrollment.create({ data: { userId: user, courseId: course.id } });
        const chapter = await db.chapter.findFirstOrThrow({ where: { courseId: course.id } });
        const lesson = await db.lesson.create({
          data: { courseId: course.id, chapterId: chapter.id, title: prefix },
        });
        const hidden = await db.lesson.create({
          data: {
            courseId: course.id,
            chapterId: chapter.id,
            title: prefix,
            opensAt: new Date(Date.now() + day),
          },
        });
        lessonIds.push(lesson.id, hidden.id);
        for (const lessonId of lessonIds) {
          await db.lessonNote.create({
            data: {
              ...owner(org),
              courseId: course.id,
              lessonId,
              body: prefix,
              revision: 2,
              createdAt: when(-day),
              updatedAt: when(day),
            },
          });
          await db.learningProgress.create({
            data: { userId: user, courseId: course.id, lessonId, completed: true, updatedAt: when(day) },
          });
        }
        const versions = await db.questionVersion.findMany({
          where: { question: { organizationId: org, courseId: course.id } },
          take: 3,
        });
        assert.equal(versions.length, 3, '种子课程需包含三道练习题');
        await db.practiceSession.create({
          data: {
            ...owner(org),
            courseId: course.id,
            snapshot: [],
            answers: {
              create: versions.map((v, i) => ({
                questionVersionId: v.id,
                questionId: v.questionId,
                value: '',
                correct: [true, false, null][i],
                answeredAt: when(day),
              })),
            },
          },
        });
        await db.mistakeRecord.create({
          data: { userId: user, courseId: course.id, questionId: versions[0].questionId },
        });
        const parent = {
          organizationId: org,
          courseId: course.id,
          creatorId: teacher.id,
          title: prefix,
          status: 'published',
        };
        const assignment = await db.assignment.create({
          data: {
            ...parent,
            opensAt: when(-day),
            dueAt: when(4 * day),
            totalCents: 2000,
            attachmentIds: [],
            audience: { create: { userId: user } },
          },
        });
        assignmentIds.push(assignment.id);
        await db.assignmentSubmission.createMany({
          data: [
            { scoreCents: 1000 },
            { scoreCents: 1600 },
            { scoreCents: 2000, gradingStatus: 'pending' },
            { scoreCents: 0, releasedAt: null },
            { scoreCents: 2500 },
          ].map((overrides, i) => ({
            userId: user,
            assignmentId: assignment.id,
            version: i + 1,
            idempotencyKey: prefix + i,
            answers: {},
            attachmentIds: [],
            late: false,
            submittedAt: when(day),
            gradingStatus: 'graded',
            releasedAt: when(2 * day),
            ...overrides,
          })),
        });
        const exam = await db.exam.create({
          data: {
            ...parent,
            startsAt: when(-day),
            endsAt: when(3 * day),
            entryClosesAt: when(2 * day),
            durationMinutes: 60,
            totalCents: 500,
            passCents: 300,
            scoreReleaseAt: when(3 * day),
            graderIds: [],
            audience: { create: { userId: user } },
          },
        });
        examIds.push(exam.id);
        await db.examAttempt.createMany({
          data: [
            { scoreCents: 250 },
            { scoreCents: 500, releaseStatus: 'hidden' },
            { scoreCents: 0, gradingStatus: 'pending' },
            { scoreCents: 0, status: 'in_progress' },
          ].map((overrides, i) => ({
            userId: user,
            examId: exam.id,
            number: i + 1,
            status: 'submitted',
            gradingStatus: 'graded',
            releaseStatus: 'released',
            startedAt: when(2 * day),
            submittedAt: when(2 * day + i),
            deadlineAt: when(3 * day),
            questionOrder: [],
            optionOrder: {},
            flags: [],
            ...overrides,
          })),
        });
        const data = await report(school);
        assert.equal(data.metrics.lessonNotes.value, 1);
        assert.equal(data.metrics.lessonNotes.previous, 1);
        assert.equal(data.metrics.completedLessons.value, 1);
        assert.equal(data.metrics.practiceQuestions.value, 3);
        assert.equal(data.metrics.practiceAccuracy.value, 50);
        assert.equal(data.metrics.completedAssignments.value, 1);
        assert.equal(data.metrics.completedExams.value, 1);
        assert.equal(data.metrics.averageScore.value, 65);
        assert.deepEqual(
          data.suggestions.map((r: { targetPath: string }) => r.targetPath),
          ['/practice?tab=mistakes'],
        );
        // Later reader-position and note edits must retain last week's known work.
        await call(school, '/lessons/' + lesson.id + '/progress', 200, 'PUT', {
          completed: true,
          positionSeconds: 5,
        });
        const existing = await db.lessonNote.findFirstOrThrow({
          where: { lessonId: lesson.id, userId: user },
        });
        await call(school, '/lessons/' + lesson.id + '/note', 200, 'PUT', {
          noteId: existing.id,
          revision: existing.revision,
          body: '更新',
          pinned: false,
        });
        const retained = await report(school);
        assert.equal(retained.metrics.completedLessons.value, 1);
        assert.equal(retained.metrics.lessonNotes.value, 1);
        assert.equal(
          (
            await db.auditLog.findFirstOrThrow({
              where: { userId: user, resourceType: 'Lesson', resourceId: lesson.id },
            })
          ).action,
          'lesson.progress.completed_snapshot',
        );
        for (const completed of [false, true, true]) {
          await call(school, '/lessons/' + lesson.id + '/progress', 200, 'PUT', {
            completed,
            positionSeconds: 6,
          });
        }
        const thisWeek = (await call(school, path)).data;
        assert.equal(thisWeek.metrics.completedLessons.value, 1);
        assert.equal(thisWeek.metrics.completedLessons.previous, 1);
        assert.equal(
          await db.auditLog.count({
            where: {
              organizationId: org,
              userId: user,
              resourceId: lesson.id,
              action: 'lesson.progress.complete',
            },
          }),
          1,
        );
        await db.examAudience.updateMany({
          where: { examId: exam.id, userId: user },
          data: { eligible: false },
        });
        const ineligible = await report(school);
        assert.equal(ineligible.metrics.averageScore.value, 80);
        assert.equal(ineligible.metrics.completedExams.value, 0);
        await db.enrollment.updateMany({
          where: { userId: user, courseId: course.id },
          data: { active: false },
        });
        const revoked = await report(school);
        for (const name of [
          'completedAssignments',
          'completedExams',
          'practiceQuestions',
          'completedLessons',
          'lessonNotes',
        ])
          assert.equal(revoked.metrics[name].value, 0, name);
        assert.equal(revoked.metrics.averageScore.value, null);
        assert.deepEqual(revoked.suggestions, []);
        await db.user.update({
          where: { id: user },
          data: { organizationId: personal.org, accountMode: 'PERSONAL', authVersion: { increment: 1 } },
        });
        await call(school, path, 401);
        assert.equal((await report(await login(prefix))).metrics.focusMinutes.value, 2);
      },
    );
  } finally {
    await db.focusSession.deleteMany({ where: { title: prefix } });
    await db.algorithmSubmission.deleteMany({
      where: { OR: [{ userId: user }, { organizationId: personal.org }] },
    });
    await db.personalTask.deleteMany({ where: { userId: user } });
    await db.standaloneNote.deleteMany({ where: { userId: user } });
    await db.lessonNote.deleteMany({ where: { userId: user } });
    await db.learningProgress.deleteMany({ where: { userId: user } });
    await db.lesson.deleteMany({ where: { id: { in: lessonIds } } });
    await db.practiceSession.deleteMany({ where: { userId: user } });
    await db.mistakeRecord.deleteMany({ where: { userId: user } });
    await db.examAttempt.deleteMany({ where: { userId: user } });
    await db.exam.deleteMany({ where: { id: { in: examIds } } });
    await db.assignmentSubmission.deleteMany({ where: { userId: user } });
    await db.assignment.deleteMany({ where: { id: { in: assignmentIds } } });
    await db.enrollment.deleteMany({ where: { userId: user } });
    await db.auditLog.deleteMany({ where: { userId: user } });
    await db.systemSetting.deleteMany({ where: { organizationId: personal.org } });
    await db.session.deleteMany({ where: { userId: user } });
    await db.userRole.deleteMany({ where: { userId: user } });
    await db.user.delete({ where: { id: user } });
    await db.organization.delete({ where: { id: personal.org } });
    await db.$disconnect();
  }
});
