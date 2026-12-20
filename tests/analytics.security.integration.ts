import 'dotenv/config';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../apps/api/src/auth/password';

if (!process.env.TEST_BASE_URL || process.env.NODE_ENV === 'production')
  throw new Error('Security tests require TEST_BASE_URL and an isolated development database');
const db = new PrismaClient();
const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:3001';
after(() => db.$disconnect());

async function login(username: string) {
  const response = await fetch(base + '/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password: process.env.DEV_SEED_PASSWORD }),
  });
  assert.equal(response.status, 201, await response.clone().text());
  const body = await response.json();
  const cookie = response.headers
    .getSetCookie()
    .map((x) => x.split(';')[0])
    .join('; ');
  return {
    request: (path: string) => fetch(base + '/api' + path, { headers: { cookie } }),
    get: async (path: string) => {
      const r = await fetch(base + '/api' + path, { headers: { cookie } });
      assert.equal(r.status, 200, await r.clone().text());
      return r;
    },
    csrf: body.csrfToken,
  };
}

test('Analytics filters the selected class roster consistently in details, statistics and CSV', async () => {
  const suffix = randomUUID();
  const teacherUser = await db.user.create({
    data: {
      organizationId: 'org-demo',
      username: 'analytics-' + suffix,
      name: '统计审查教师',
      passwordHash: hashPassword(process.env.DEV_SEED_PASSWORD!),
      roles: { create: { roleId: 'TEACHER' } },
    },
  });
  const course = await db.course.create({
    data: {
      organizationId: 'org-demo',
      title: '班级范围审查-' + suffix,
      teacherId: teacherUser.id,
      status: 'PUBLISHED',
    },
  });
  await db.teachingAssignment.create({ data: { courseId: course.id, userId: teacherUser.id } });
  await db.enrollment.createMany({
    data: ['u-student', 'u-student2'].map((userId) => ({ courseId: course.id, userId })),
  });
  const classes = await Promise.all(
    ['A', 'B', 'empty'].map((name) =>
      db.class.create({
        data: {
          organizationId: 'org-demo',
          name: '范围-' + name + suffix,
          grade: '审查',
        },
      }),
    ),
  );
  await db.courseClass.createMany({
    data: classes.map((c) => ({ courseId: course.id, classId: c.id, name: c.name })),
  });
  await db.classMember.createMany({
    data: [
      { classId: classes[0].id, userId: 'u-student' },
      { classId: classes[1].id, userId: 'u-student2' },
    ],
  });
  const task = await db.assignment.create({
    data: {
      organizationId: 'org-demo',
      courseId: course.id,
      creatorId: teacherUser.id,
      title: '班级成绩-' + suffix,
      status: 'published',
      opensAt: new Date(Date.now() - 3600000),
      dueAt: new Date(Date.now() + 3600000),
      totalCents: 1000,
      attachmentIds: [],
      audience: { create: [{ userId: 'u-student' }, { userId: 'u-student2' }] },
    },
  });
  await db.assignmentSubmission.createMany({
    data: ['u-student', 'u-student2'].map((userId, i) => ({
      assignmentId: task.id,
      userId,
      version: 1,
      idempotencyKey: suffix + i,
      answers: {},
      attachmentIds: [],
      late: false,
      gradingStatus: 'graded',
      scoreCents: i ? 900 : 500,
      releasedAt: new Date(Date.now() - 1000),
    })),
  });
  const past = new Date(Date.now() - 60000);
  const future = new Date(Date.now() + 3600000);
  // Invalid or older versions must never replace a valid released mark or create extra samples.
  await db.assignmentSubmission.createMany({
    data: [
      { version: 2, gradingStatus: 'pending', releasedAt: past },
      { version: 3, gradingStatus: 'graded', releasedAt: null },
      { version: 4, gradingStatus: 'graded', releasedAt: future },
      { version: 5, gradingStatus: 'graded', releasedAt: past, status: 'returned' },
    ].map((v) => ({
      assignmentId: task.id,
      userId: 'u-student2',
      idempotencyKey: suffix + v.version,
      answers: {},
      attachmentIds: [],
      late: false,
      scoreCents: 0,
      ...v,
    })),
  });
  const exam = await db.exam.create({
    data: {
      organizationId: 'org-demo',
      courseId: course.id,
      creatorId: teacherUser.id,
      title: '百分制边界',
      status: 'published',
      startsAt: new Date(past.getTime() - 3600000),
      endsAt: past,
      entryClosesAt: past,
      durationMinutes: 60,
      passCents: 1800,
      totalCents: 2000,
      scoreReleaseAt: past,
      graderIds: [teacherUser.id],
      audience: { create: [{ userId: 'u-student' }, { userId: 'u-student2' }] },
    },
  });
  await db.examAttempt.createMany({
    data: [
      { number: 1, scoreCents: 1000, submittedAt: past },
      { number: 2, scoreCents: 1200 },
      { number: 3, scoreCents: 2000, gradingStatus: 'pending' },
      { number: 4, scoreCents: 2000, releaseStatus: 'hidden' },
      { number: 5, scoreCents: 2000, status: 'in_progress' },
    ].map((v) => ({
      examId: exam.id,
      userId: 'u-student2',
      status: 'submitted',
      gradingStatus: 'graded',
      releaseStatus: 'released',
      submittedAt: new Date(),
      // Keep the active attempt open while the real timeout worker runs.
      deadlineAt: v.status === 'in_progress' ? future : past,
      questionOrder: [],
      optionOrder: {},
      flags: [],
      ...v,
    })),
  });
  const unrelatedClass = await db.class.create({
    data: { organizationId: 'org-demo', grade: '其他', name: suffix + '非关联班级' },
  });
  await db.classMember.create({ data: { classId: unrelatedClass.id, userId: 'u-student2' } });
  const teacher = await login(teacherUser.username);
  const path = `/analytics?courseId=${course.id}&classId=${classes[0].id}`;
  const report = await (await teacher.get(path)).json();
  assert.deepEqual(
    report.students.map((x: any) => x.id),
    ['u-student'],
  );
  assert.deepEqual(
    report.scoreTrend.map((x: any) => x.userId),
    ['u-student'],
  );
  assert.equal(report.metrics[0].value, 50);
  assert.equal(report.taskSummary.expectedSubmissions, 1);
  assert.equal(report.taskSummary.submitted, 1);
  assert.deepEqual(
    report.classComparison.map((x: any) => x.id),
    [classes[0].id],
  );
  assert.deepEqual(
    report.scoreBands.map((b: any) => [b.count, b.share]),
    [
      [1, 100],
      [0, 0],
      [0, 0],
      [0, 0],
      [0, 0],
    ],
  );
  const whole = await (await teacher.get(`/analytics?courseId=${course.id}`)).json();
  assert.deepEqual(
    whole.courseComparison.map((r: any) => [
      r.id,
      r.studentCount,
      r.scoreCount,
      r.averageScore,
      r.passRate,
      r.excellentRate,
      r.practiceAccuracy,
    ]),
    [[course.id, 2, 3, 66.7, 66.7, 33.3, null]],
  );
  assert.deepEqual(
    whole.scoreBands.map((b: any) => b.count),
    [1, 1, 0, 0, 1],
  );
  assert.equal(whole.classComparison.find((r: any) => r.id === classes[1].id).averageScore, 75);
  assert.ok(!whole.classComparison.some((r: any) => r.id === unrelatedClass.id));
  assert.equal((await teacher.request('/analytics?courseId=course-math')).status, 403);
  const noTerm = await (await teacher.get(`/analytics?courseId=${course.id}&termId=${suffix}`)).json();
  assert.deepEqual(noTerm.courseComparison, []);
  assert.deepEqual(noTerm.classComparison, []);
  assert.ok(noTerm.scoreBands.every((b: any) => b.count === 0 && b.share === null));
  await db.enrollment.update({
    where: { courseId_userId: { courseId: course.id, userId: 'u-student2' } },
    data: { active: false },
  });
  const removed = await (await teacher.get(`/analytics?courseId=${course.id}`)).json();
  assert.equal(removed.courseComparison[0].scoreCount, 1);
  assert.equal(removed.courseComparison[0].studentCount, 1);
  await db.enrollment.update({
    where: { courseId_userId: { courseId: course.id, userId: 'u-student2' } },
    data: { active: true },
  });
  const empty = await (await teacher.get(`/analytics?courseId=${course.id}&classId=${classes[2].id}`)).json();
  assert.equal(empty.classComparison[0].studentCount, 0);
  assert.equal(empty.classComparison[0].averageScore, null);
  assert.equal(empty.students.length, 0);
  assert.equal(empty.scoreTrend.length, 0);
  assert.equal(empty.taskSummary.expectedSubmissions, 0);
  assert.equal(empty.hasExportData, false);
  const reportPath = path.replace('/analytics?', '/analytics/export?format=report&');
  assert.equal((await teacher.request(reportPath)).status, 403);
  const student = await login('student');
  const studentReport = await (await student.get(`/analytics?courseId=${course.id}`)).json();
  assert.ok(!('scoreBands' in studentReport) && !('courseComparison' in studentReport));
  assert.deepEqual(studentReport.classComparison, []);
  const own = await student.get(`/analytics/export?format=report&courseId=${course.id}`);
  const bytes = Buffer.from(await own.arrayBuffer());
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  const personalCsv = bytes.toString('utf8');
  assert.match(personalCsv, /"汇总概览","平均成绩","50"/);
  assert.match(personalCsv, /"成绩明细","班级成绩-[^"]+","50"/);
  assert.match(personalCsv, /"知识点掌握度"/);
  assert(!personalCsv.includes('u-student2'));
  assert(!personalCsv.includes('应提交作业'));
  assert.equal((await student.request(`/analytics/export?courseId=${course.id}`)).status, 403);
  const grant = await db.sensitiveGrant.create({
    data: {
      organizationId: 'org-demo',
      userId: teacherUser.id,
      grantedBy: 'u-super',
      permissionId: 'data.export',
      reason: '隔离库班级范围回归',
      expiresAt: new Date(Date.now() + 60000),
    },
  });
  try {
    const csv = await (await teacher.get(path.replace('/analytics?', '/analytics/export?'))).text();
    assert(csv.includes('u-student'));
    assert(!csv.includes('u-student2'));
    assert.equal(csv.trim().split('\r\n').length, 2);
    const scoped = await (await teacher.get(reportPath)).text();
    assert.match(scoped, /"汇总概览","应提交作业","1"/);
    assert.match(scoped, /"成绩明细","班级成绩-[^"]+","50"/);
    assert(!scoped.includes('u-student2'));
    assert.equal((await teacher.request(reportPath.replace(classes[0].id, classes[2].id))).status, 400);
  } finally {
    await db.sensitiveGrant.delete({ where: { id: grant.id } });
  }
  assert.equal((await teacher.request(reportPath)).status, 403);
  const newAdmin = (organizationId: string) =>
    db.user.create({
      data: {
        organizationId,
        username: 'stats-admin-' + randomUUID(),
        name: '分析管理员',
        passwordHash: teacherUser.passwordHash,
        roles: { create: { roleId: 'ADMIN' } },
      },
    });
  const otherOrg = await db.organization.create({ data: { name: '隔离院校-' + suffix } });
  const foreignClass = await db.class.create({
    data: { organizationId: otherOrg.id, grade: '一', name: '其他院校班级' },
  });
  const outsider = await newAdmin(otherOrg.id);
  const adminUser = await newAdmin('org-demo');
  const admin = await login(adminUser.username);
  const otherAdmin = await login(outsider.username);
  assert.equal((await otherAdmin.request(path)).status, 404);
  assert.equal((await teacher.request('/analytics?classId=' + foreignClass.id)).status, 403);
  const sensitive = await db.sensitiveGrant.create({
    data: {
      userId: adminUser.id,
      organizationId: 'org-demo',
      grantedBy: 'u-super',
      permissionId: 'analysis.sensitive',
      expiresAt: past,
      reason: '隔离库成绩对比授权验收',
    },
  });
  async function expectRedacted() {
    const limited = await (await admin.get(path)).json();
    for (const field of ['scoreBands', 'courseComparison', 'classComparison']) assert.ok(!(field in limited));
    assert.deepEqual(limited.distribution, []);
  }
  await expectRedacted();
  await db.sensitiveGrant.update({ where: { id: sensitive.id }, data: { expiresAt: future } });
  const authorized = await (await admin.get(path)).json();
  assert.deepEqual(authorized.courseComparison, report.courseComparison);
  assert.deepEqual(authorized.scoreBands, report.scoreBands);
  assert.ok(await db.auditLog.count({ where: { userId: adminUser.id, action: 'analysis.sensitive.read' } }));
  await db.sensitiveGrant.delete({ where: { id: sensitive.id } });
  await expectRedacted();
  await db.teachingAssignment.update({
    where: { courseId_userId: { courseId: course.id, userId: teacherUser.id } },
    data: { active: false },
  });
  assert.equal((await teacher.request(path)).status, 403);
  assert.deepEqual((await (await teacher.get('/analytics')).json()).courseComparison, []);
});

test('Dashboard upcoming tasks are not hidden behind more than 100 expired tasks', async () => {
  const suffix = randomUUID();
  const studentUser = await db.user.create({
    data: {
      organizationId: 'org-demo',
      username: 'dashboard-' + suffix,
      name: '待办审查学生',
      passwordHash: hashPassword(process.env.DEV_SEED_PASSWORD!),
      roles: { create: { roleId: 'STUDENT' } },
    },
  });
  const course = await db.course.create({
    data: {
      organizationId: 'org-demo',
      title: '待办分页-' + suffix,
      teacherId: 'u-teacher',
      status: 'PUBLISHED',
    },
  });
  await db.teachingAssignment.create({ data: { courseId: course.id, userId: 'u-teacher' } });
  await db.enrollment.create({ data: { courseId: course.id, userId: studentUser.id } });
  const taskIds = Array.from({ length: 102 }, () => randomUUID());
  await db.assignment.createMany({
    data: taskIds.map((id, i) => ({
      id,
      organizationId: 'org-demo',
      courseId: course.id,
      creatorId: 'u-teacher',
      title: '分页-' + suffix + '-' + i,
      status: 'published',
      opensAt: new Date(Date.now() - 86400000),
      dueAt: new Date(Date.now() + (i === 101 ? 600000 : -3600000)),
      totalCents: 100,
      attachmentIds: [],
    })),
  });
  await db.assignmentAudience.createMany({
    data: taskIds.map((assignmentId) => ({ assignmentId, userId: studentUser.id })),
  });
  const student = await login(studentUser.username);
  const dashboard = await (await student.get('/dashboard')).json();
  assert(
    dashboard.tasks.some((x: any) => x.id === taskIds[101]),
    'An upcoming task was hidden by expired rows',
  );
});
