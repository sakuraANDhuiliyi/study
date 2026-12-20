import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gradingAllowed, gradingTarget, queueQuery } from '../apps/api/src/assessment/grading-queue.service';
import { gradingFilter, gradingStatus, gradingTypes } from '../apps/web/src/pages/assessments/grading-view';

test('批阅权限取当前机构身份、实际课程和批改能力的交集', () => {
  const teacher = {
    accountMode: 'ORGANIZATION',
    role: 'TEACHER',
    permissions: ['assessment.grade', 'course.read', 'course.manage'],
  };
  assert.ok(gradingAllowed(teacher));
  for (const permission of teacher.permissions)
    assert.equal(
      gradingAllowed({ ...teacher, permissions: teacher.permissions.filter((p) => p !== permission) }),
      false,
    );
  assert.equal(gradingAllowed({ ...teacher, accountMode: 'PERSONAL' }), false);
  assert.equal(gradingAllowed({ ...teacher, role: 'STUDENT' }), false);
  assert.equal(gradingAllowed({ ...teacher, role: 'ADMIN' }), false);
  assert.equal(
    gradingAllowed({ ...teacher, role: 'ADMIN', permissions: ['course.admin', 'assessment.grade'] }),
    true,
  );
});
test('队列校验类型、页码、每页数量与可接受的筛选维度', () => {
  assert.deepEqual(queueQuery.parse({}), { type: 'all', page: 1, pageSize: 20 });
  for (const q of [
    { type: 'other' },
    { page: '2.5' },
    { pageSize: 0 },
    { pageSize: 101 },
    { courseId: '' },
    { userId: 'other' },
    { organizationId: 'external' },
  ])
    assert.equal(queueQuery.safeParse(q).success, false);
});
test('队列直达路径精确到记录且编码各个路径与查询片段', () => {
  const r = { id: 'id?/x', parentId: 'a/b' };
  assert.equal(gradingTarget({ ...r, type: 'assignment' }), '/assignments/a%2Fb?submission=id%3F%2Fx');
  assert.equal(gradingTarget({ ...r, type: 'appeal' }), '/appeals?appeal=id%3F%2Fx');
  assert.equal(gradingTarget({ ...r, type: 'exam' }), '/grading/exam/id%3F%2Fx');
});
test('批阅中心从深链接恢复类型、课程和页码，状态区分逾期与自动交卷', () => {
  assert.deepEqual(gradingFilter(new URLSearchParams('type=exam&page=3&courseId=c')), {
    type: 'exam',
    courseId: 'c',
    page: 3,
  });
  for (const type of ['invalid', '__proto__', 'constructor'])
    assert.equal(gradingFilter(new URLSearchParams({ type })).type, 'all');
  assert.equal(gradingFilter(new URLSearchParams('page=-2')).page, 1);
  assert.equal(new Set(Object.values(gradingTypes).map((m) => m.key)).size, 4);
  assert.equal(gradingStatus({ type: 'exam', late: false, status: 'timed_out' }), '自动交卷 · 待阅');
  assert.equal(gradingStatus({ type: 'assignment', late: true, status: 'submitted' }), '迟交 · 待批');
});
