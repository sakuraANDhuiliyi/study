import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  currentNavigation,
  navigationFor,
  searchNavigation,
} from '../apps/web/src/components/navigation/catalog';

const student = {
  role: 'STUDENT',
  accountMode: 'ORGANIZATION' as const,
  permissions: ['learning.use', 'course.read', 'communication.read'],
};
const paths = (groups: ReturnType<typeof navigationFor>, query = '') =>
  searchNavigation(groups, query).map((item) => item.path);

test('searches visible titles, multilingual keywords, group and path with normalized terms', () => {
  const groups = navigationFor(student);
  assert.deepEqual(paths(groups, '实验 SQL'), ['/academics']);
  assert.deepEqual(paths(groups, '／ＰＲＯＧＲＡＭＭＩＮＧ／creative'), ['/programming/creative']);
  assert.deepEqual(paths(groups, '协作 帖子'), ['/algorithms/forum']);
  assert.ok(paths(groups, '学习').includes('/planner'));
  assert.deepEqual(paths(groups, '不存在的路由'), []);
  assert.deepEqual(paths(groups, '用户管理'), []);
});

test('learning-only personal accounts cannot discover institution routes by searching their paths', () => {
  const personal = navigationFor({ ...student, accountMode: 'PERSONAL', permissions: ['learning.use'] });
  for (const path of [
    '/courses',
    '/assignments',
    '/exams',
    '/communication',
    '/live',
    '/admin',
  ])
    assert.deepEqual(paths(personal, path), []);
  assert.deepEqual(paths(personal, '学习周报'), ['/analytics']);
  assert.ok(paths(personal).includes('/programming'));
  assert.ok(paths(personal).includes('/organization'));
  assert.ok(!paths(personal).includes('/ai-study'));
});

test('current role, not a union of role grants, controls teacher/admin pages', () => {
  const teacher = navigationFor({
    role: 'TEACHER',
    permissions: ['course.read', 'question.manage', 'assessment.manage'],
  });
  assert.ok(paths(teacher).includes('/ai-authoring'));
  assert.ok(paths(teacher).includes('/assignments'));
  assert.ok(!paths(teacher).includes('/appeals'));
  assert.ok(!paths(teacher).includes('/algorithms'));
  assert.ok(!paths(teacher).includes('/analytics'));
  const adminWith = (permissions: string[]) => navigationFor({ role: 'ADMIN', permissions });
  assert.deepEqual(paths(adminWith(['org.manage']), '/admin/academics'), []);
  assert.deepEqual(paths(adminWith(['users.manage']), '/admin/academics'), []);
  assert.deepEqual(paths(adminWith(['users.manage', 'org.manage']), '/admin/academics'), [
    '/admin/academics',
  ]);
  assert.deepEqual(
    paths(navigationFor({ ...student, permissions: ['users.manage', 'org.manage'] }), '/admin'),
    [],
  );
});

test('a revoked route permission or current-space switch removes all matching commands', () => {
  const noLearning = paths(navigationFor({ ...student, permissions: ['course.read'] }));
  for (const path of [
    '/algorithms',
    '/programming',
    '/academics',
    '/practice',
    '/assignments',
    '/communication',
  ])
    assert.ok(!noLearning.includes(path), path);
  const disabled = paths(
    navigationFor({ ...student, features: { practice: false, live: false, communication: false } }),
  );
  for (const path of [
    '/algorithms',
    '/algorithms/forum',
    '/ai-study',
    '/programming/creative',
    '/academics',
    '/practice',
    '/live',
    '/communication',
  ])
    assert.ok(!disabled.includes(path), path);
  assert.ok(disabled.includes('/courses'));
  assert.ok(disabled.includes('/notifications'));
  const forumOff = navigationFor({
    ...student,
    features: { practice: true, live: true, communication: false },
  });
  assert.ok(!paths(forumOff, 'forum').length);
  assert.ok(paths(forumOff).includes('/algorithms'));
});

test('active parent chooses the most specific accessible route and respects segment boundaries', () => {
  const groups = navigationFor(student);
  assert.equal(currentNavigation(groups, '/algorithms/forum/my-post')?.path, '/algorithms/forum');
  assert.equal(currentNavigation(groups, '/algorithms/two-sum')?.path, '/algorithms');
  assert.equal(currentNavigation(groups, '/programming/creative/idea')?.path, '/programming/creative');
  assert.equal(currentNavigation(groups, '/exam-attempts/abc')?.path, '/exams');
  assert.equal(currentNavigation(groups, '/algorithms-extra'), undefined);
  assert.equal(currentNavigation(groups, '/admin/audit'), undefined);
});

test('standalone notes use current learning or teaching access independently of professional practice', () => {
  const personal = { ...student, accountMode: 'PERSONAL' as const };
  const findNotes = (user: Parameters<typeof navigationFor>[0]) =>
    paths(navigationFor(user, 'commands'), '/notes');
  assert.deepEqual(findNotes({ ...personal, permissions: ['learning.use'] }), ['/notes']);
  assert.deepEqual(findNotes({ ...personal, permissions: ['course.read'] }), []);
  const features = { practice: false, live: true, communication: true };
  assert.deepEqual(findNotes({ ...personal, features }), ['/notes']);
  assert.deepEqual(findNotes({ ...student, permissions: ['learning.use'] }), ['/notes']);
  assert.deepEqual(findNotes({ ...student, role: 'TEACHER', permissions: ['course.read'] }), ['/notes']);
  assert.deepEqual(findNotes({ ...student, role: 'TEACHER', permissions: ['learning.use'] }), []);
  assert.deepEqual(findNotes({ ...student, permissions: [] }), []);
  assert.deepEqual(findNotes({ ...student, features }), ['/notes']);
});

test('command-only shortcuts resolve static destinations within the active role and space', () => {
  const personal = { ...student, accountMode: 'PERSONAL' as const };
  const commands = navigationFor(personal, 'commands');
  assert.deepEqual(paths(commands, '个人资料'), ['/profile']);
  assert.deepEqual(paths(commands, '消息通知'), ['/notifications']);
  assert.deepEqual(paths(commands, '学习记录'), ['/academics/records']);
  assert.deepEqual(paths(commands, '安卓'), ['/programming/android']);
  assert.deepEqual(paths(commands, '后台任务'), []);
  assert.deepEqual(paths(navigationFor(personal), '个人资料'), []);
  const admin = { role: 'ADMIN', permissions: ['audit.read'] };
  assert.deepEqual(paths(navigationFor(admin, 'commands'), '后台任务'), ['/admin/audit?tab=jobs']);
  assert.deepEqual(paths(navigationFor({ ...admin, permissions: [] }, 'commands'), '后台任务'), []);
});

test('personal home requires the same learning access as its Academics home page', () => {
  const personal = { ...student, accountMode: 'PERSONAL' as const };
  for (const surface of ['sidebar', 'commands'] as const) {
    const hasHome = (user: Parameters<typeof navigationFor>[0]) =>
      paths(navigationFor(user, surface)).includes('/');
    assert.ok(hasHome(personal));
    assert.ok(!hasHome({ ...personal, permissions: ['course.read'] }));
    assert.ok(!hasHome({ ...personal, features: { practice: false, communication: true, live: true } }));
    assert.ok(hasHome({ ...student, permissions: [] }));
  }
});

test('批阅与专注入口仅属于当前工作身份及空间，两种导航遵循同一规则', () => {
  const organization = { ...student, accountMode: 'ORGANIZATION' as const };
  const personal = { ...student, accountMode: 'PERSONAL' as const };
  const teacher = {
    ...organization,
    role: 'TEACHER',
    permissions: ['course.read', 'course.manage', 'assessment.grade'],
  };
  const admin = { ...organization, role: 'ADMIN', permissions: ['course.admin', 'assessment.grade'] };
  for (const surface of ['commands', 'sidebar'] as const) {
    const items = (u: Parameters<typeof navigationFor>[0]) =>
      navigationFor(u, surface).flatMap((group) => group.items.map((item) => item.path));
    for (const u of [organization, personal]) {
      assert.ok(items(u).includes('/focus'));
      assert.ok(!items({ ...u, permissions: [...u.permissions, 'assessment.grade'] }).includes('/grading'));
      assert.ok(!items({ ...u, permissions: ['course.read'] }).includes('/focus'));
    }
    for (const u of [teacher, admin]) {
      assert.ok(items(u).includes('/grading'));
      assert.ok(!items(u).includes('/focus'));
      assert.ok(
        !items({ ...u, permissions: u.permissions.filter((p) => p !== 'assessment.grade') }).includes(
          '/grading',
        ),
      );
      assert.ok(!items({ ...u, accountMode: 'PERSONAL' }).includes('/grading'));
    }
    assert.ok(!items({ ...teacher, permissions: ['assessment.grade', 'course.read'] }).includes('/grading'));
    assert.equal(
      currentNavigation(navigationFor(teacher, surface), '/grading/exam/attempt')?.path,
      '/grading',
    );
  }
});
