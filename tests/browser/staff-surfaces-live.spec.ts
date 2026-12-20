import { test, expect, type Locator, type Page } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { hashPasswordAsync } from '../../apps/api/src/auth/password';

function isLocalReview() {
  try {
    const [db, api, web] = [
      process.env.DATABASE_URL,
      process.env.TEST_BASE_URL,
      process.env.WEB_BASE_URL,
    ].map((url) => new URL(url!));
    return (
      process.env.NODE_ENV === 'test' &&
      /review/i.test(db.pathname) &&
      [db, api, web].every((url) => ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
    );
  } catch {
    return false;
  }
}
test.skip(!isLocalReview(), '需要隔离 PostgreSQL、生产构建与本机测试 API');
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

async function login(page: Page, username: string, password = process.env.DEV_SEED_PASSWORD) {
  expect(
    (
      await page.request.post('/api/auth/login', {
        data: { username, password },
      })
    ).status(),
  ).toBe(201);
}
for (const role of ['teacher', 'admin'] as const) {
  test(`${role} 的成绩分布、课程班级对比与导出遵循同一授权范围`, async ({ page }) => {
    test.setTimeout(100000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    const db = new PrismaClient();
    const suffix = randomBytes(6).toString('hex');
    const password = `Staff-${randomBytes(24).toString('base64url')}!`;
    const userIds: string[] = [];
    const grants: string[] = [];
    let organizationId = '';
    try {
      // Fresh actors and grants cannot inherit or alter earlier suites' seed permissions.
      const organization = await db.organization.create({ data: { name: `导出隔离验收-${suffix}` } });
      organizationId = organization.id;
      const passwordHash = await hashPasswordAsync(password);
      const actor = await db.user.create({
        data: {
          organizationId,
          username: `staff_${role}_${suffix}`,
          name: '导出验收教职工',
          passwordHash,
          roles: { create: { roleId: role.toUpperCase() } },
        },
      });
      userIds.push(actor.id);
      const teacher =
        role === 'teacher'
          ? actor
          : await db.user.create({
              data: {
                organizationId,
                username: `staff_author_${suffix}`,
                name: '课程授课教师',
                passwordHash,
                roles: { create: { roleId: 'TEACHER' } },
              },
            });
      if (teacher.id !== actor.id) userIds.push(teacher.id);

      const student = await db.user.create({
        data: {
          organizationId,
          username: `staff_student_${suffix}`,
          name: '导出验收学生',
          passwordHash,
          roles: { create: { roleId: 'STUDENT' } },
        },
      });
      userIds.push(student.id);
      const course = await db.course.create({
        data: {
          organizationId,
          teacherId: teacher.id,
          title: '数据库原理与实践',
          status: 'PUBLISHED',
          createdAt: new Date(Date.now() - 60000),
        },
      });
      await db.teachingAssignment.create({ data: { courseId: course.id, userId: teacher.id } });
      await db.enrollment.create({ data: { courseId: course.id, userId: student.id } });
      const cls = await db.class.create({ data: { organizationId, name: '软件工程一班', grade: '大二' } });
      await db.courseClass.create({ data: { courseId: course.id, classId: cls.id, name: cls.name } });
      await db.classMember.create({ data: { userId: student.id, classId: cls.id } });
      const question = await db.question.create({
        data: {
          organizationId,
          courseId: course.id,
          creatorId: teacher.id,
          versions: {
            create: {
              version: 1,
              type: 'boolean',
              stem: '主键能唯一标识表中的一条记录。',
              options: [],
              answer: true,
              rules: {},
              scoreCents: 100,
              knowledgePoints: [],
              tags: [],
              children: [],
            },
          },
        },
        include: { versions: true },
      });
      for (const [index, title] of ['关系模型', '实体联系图', '索引应用', '查询优化', '综合实践'].entries()) {
        await db.assignment.create({
          data: {
            organizationId,
            courseId: course.id,
            creatorId: teacher.id,
            title,
            status: 'published',
            opensAt: new Date(Date.now() - 60000),
            // The fixture is about released marks, outside the reminder worker's next-day window.
            dueAt: new Date(Date.now() + 7 * 86400000),
            totalCents: 200,
            attachmentIds: [],
            audience: { create: { userId: student.id } },
            items: { create: { questionVersionId: question.versions[0].id, position: 0 } },
            submissions: {
              create: {
                userId: student.id,
                version: 1,
                idempotencyKey: suffix,
                answers: {},
                attachmentIds: [],
                late: false,
                gradingStatus: 'graded',
                scoreCents: [104, 140, 152, 170, 184][index],
                releasedAt: new Date(Date.now() - 1000),
              },
            },
          },
        });
      }
      await db.practiceSession.create({
        data: {
          organizationId,
          courseId: course.id,
          userId: student.id,
          snapshot: [],
          answers: {
            create: {
              questionId: question.id,
              questionVersionId: question.versions[0].id,
              value: true,
              correct: true,
            },
          },
        },
      });
      // The target is deliberately beyond the selector's first page, making its search contract explicit.
      for (let index = 0; index < 21; index++) {
        const recent = await db.course.create({
          data: {
            organizationId,
            teacherId: teacher.id,
            title: `其他课程-${suffix}-${index}`,
            status: 'PUBLISHED',
          },
        });
        await db.teachingAssignment.create({ data: { courseId: recent.id, userId: teacher.id } });
      }
      async function grant(permissionId: string) {
        const grant = await db.sensitiveGrant.create({
          data: {
            userId: actor.id,
            organizationId,
            grantedBy: actor.id,
            permissionId,
            reason: '隔离浏览器教学分析验证',
            expiresAt: new Date(Date.now() + 600000),
          },
        });
        grants.push(grant.id);
      }
      await login(page, actor.username, password);
      const firstPage = await page.request.get('/api/courses?page=1&pageSize=20');
      expect(firstPage.status()).toBe(200);
      expect((await firstPage.json()).items.some((item: { id: string }) => item.id === course.id)).toBe(
        false,
      );
      await page.goto('/analytics');
      const button = page.getByRole('button', { name: '导出 CSV' });
      await expect(button).toBeDisabled();
      await expect(button).toHaveAccessibleDescription(/数据导出/);
      const report = '/api/analytics/export?format=report&courseId=' + course.id;
      expect((await page.request.get(report)).status()).toBe(403);
      await grant('data.export');
      if (role === 'admin') {
        await page.reload();
        await expect(button).toHaveAccessibleDescription(/教学成绩明细/);
        expect((await page.request.get(report)).status()).toBe(403);
        await expect(page.getByRole('heading', { name: '课程与班级对比' })).toHaveCount(0);
        await expect(page.getByRole('heading', { name: '成绩分数段分布' })).toHaveCount(0);
        await grant('analysis.sensitive');
      }
      await page.reload();
      const control = page.getByRole('combobox', { name: '课程筛选' });
      async function selectCourse(title: string) {
        const searchResponse = page.waitForResponse((response) => {
          const url = new URL(response.url());
          return url.pathname === '/api/courses' && url.searchParams.get('search') === title;
        });
        await control.fill(title);
        expect((await searchResponse).status()).toBe(200);
        await page
          .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden):visible')
          .getByTitle(title, { exact: true })
          .click();
        await expect(control).toHaveAttribute('aria-expanded', 'false');
      }
      await selectCourse(course.title);
      await expect(button).toBeEnabled();
      const response = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/analytics/export');
      const download = page.waitForEvent('download');
      await button.click();
      const res = await response;
      expect(res.status()).toBe(200);
      expect(new URL(res.url()).searchParams.get('courseId')).toBe(course.id);
      const bytes = await readFile((await (await download).path())!);
      expect([...bytes.subarray(0, 3)]).toEqual([239, 187, 191]);
      expect(bytes.toString('utf8')).toContain('"汇总概览"');
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        for (const theme of ['light', 'dark'] as const) {
          await page.emulateMedia({ colorScheme: theme });
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
          const distribution = page.locator('.staff-score-distribution');
          const bars = distribution.getByRole('listitem');
          await expect(bars).toHaveCount(5);
          await expect(bars.nth(1)).toContainText('0 份 · 0%');
          await expect(bars.nth(2)).toContainText('2 份 · 40%');
          for (const dimension of ['课程', '班级']) {
            const panel = page.locator('.staff-performance');
            const dimensions = panel.getByRole('radiogroup', { name: '对比维度' });
            await dimensions.getByText(dimension, { exact: true }).click();
            await expect(dimensions.getByRole('radio', { name: dimension, exact: true })).toBeChecked();
            const surface = panel.getByRole(width === 390 ? 'list' : 'table', { name: dimension + '对比' });
            await expect(surface).toBeVisible();
            await expect(surface).toContainText(dimension === '课程' ? course.title : cls.name);
            for (const value of ['1 人', '5 份', '75 分', '80%', '20%', '100%'])
              await expect(surface).toContainText(value);
            expect(
              await surface.evaluate((el) =>
                [...el.querySelectorAll('th,td,h3,dt,dd'), el].some(
                  (cell) => cell.scrollWidth > cell.clientWidth + 1,
                ),
              ),
            ).toBe(false);
            expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
            const artifacts = process.env.UI_ROUND8_ARTIFACTS;
            if (artifacts) {
              const capture = async (surface: Locator, filename: string) => {
                // Element screenshots can otherwise put the heading beneath the sticky app header.
                await surface.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
                await expect
                  .poll(() =>
                    surface.evaluate((el) => {
                      const rect = el.getBoundingClientRect();
                      return el.contains(document.elementFromPoint(rect.left + 20, rect.top + 20));
                    }),
                  )
                  .toBe(true);
                await surface.screenshot({ path: join(artifacts, filename), animations: 'disabled' });
              };
              await capture(
                panel,
                `staff-${role}-${dimension === '课程' ? 'courses' : 'classes'}-${width}-${theme}.png`,
              );
              if (dimension === '课程')
                await capture(distribution, `staff-${role}-bands-${width}-${theme}.png`);
            }
          }
        }
      }
      await selectCourse(`其他课程-${suffix}-20`);
      const emptyBands = page.getByRole('list', { name: '各分数段份数与占比' });
      await expect(page.getByText('当前范围暂无已发布有效成绩')).toBeVisible();
      await expect(emptyBands.getByText('0 份', { exact: true })).toHaveCount(5);
      await expect(emptyBands.locator('.analytics-zero-marker')).toHaveCount(5);
      await expect(emptyBands).not.toContainText('0%');
      await page.getByRole('radiogroup', { name: '对比维度' }).getByText('班级', { exact: true }).click();
      await expect(page.getByText('当前课程范围内没有关联班级')).toBeVisible();
      expect(errors).toEqual([]);
      await db.sensitiveGrant.deleteMany({ where: { id: { in: grants } } });
      expect((await page.request.get(report)).status()).toBe(403);
      await page.reload();
      await expect(button).toBeDisabled();
      if (role === 'admin')
        await expect(page.getByRole('heading', { name: '课程与班级对比' })).toHaveCount(0);
    } finally {
      try {
        if (organizationId) {
          const courseIds = (
            await db.course.findMany({ where: { organizationId }, select: { id: true } })
          ).map((row) => row.id);
          await db.$transaction([
            db.$queryRaw`SELECT id FROM "Organization" WHERE id = ${organizationId} FOR UPDATE`,
            db.sensitiveGrant.deleteMany({ where: { userId: { in: userIds } } }),
            db.practiceSession.deleteMany({ where: { organizationId } }),
            db.assignmentSubmission.deleteMany({ where: { assignment: { organizationId } } }),
            db.courseClass.deleteMany({ where: { courseId: { in: courseIds } } }),
            db.classMember.deleteMany({ where: { userId: { in: userIds } } }),
            db.class.deleteMany({ where: { organizationId } }),
            db.assignment.deleteMany({ where: { organizationId } }),
            db.questionVersion.deleteMany({ where: { question: { organizationId } } }),
            db.question.deleteMany({ where: { organizationId } }),
            db.enrollment.deleteMany({ where: { courseId: { in: courseIds } } }),
            db.teachingAssignment.deleteMany({ where: { courseId: { in: courseIds } } }),
            db.course.deleteMany({ where: { organizationId } }),
            db.session.deleteMany({ where: { userId: { in: userIds } } }),
            db.notification.deleteMany({ where: { organizationId, userId: { in: userIds } } }),
            db.backgroundJob.deleteMany({ where: { organizationId } }),
            db.auditLog.deleteMany({ where: { organizationId } }),
            db.userRole.deleteMany({ where: { userId: { in: userIds } } }),
            db.user.deleteMany({ where: { id: { in: userIds } } }),
            db.organization.deleteMany({ where: { id: organizationId } }),
          ]);
        }
      } finally {
        await db.$disconnect();
      }
    }
  });
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`管理表格与命令面板在 ${viewport.width}px 保留完整可访问名称`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await login(page, 'admin');
    await page.goto('/admin/audit?tab=jobs');
    const region = page.getByRole('region', { name: '后台任务列表' });
    await expect(region).toBeVisible();
    await expect(page.getByRole('combobox', { name: '任务状态' })).toHaveCSS('appearance', 'none');
    await expect(region.getByRole('table')).not.toHaveCSS('cursor', 'pointer');
    if (viewport.width === 1440) {
      const scroller = region.locator('.ant-table-content');
      expect(await scroller.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
      await expect(region.getByRole('columnheader', { name: '计划运行时间（北京时间）' })).toHaveCSS(
        'white-space',
        'nowrap',
      );
    }
    await page.goto('/admin/users');
    await expect(page.getByRole('columnheader', { name: '学号 / 工号' })).toHaveCSS('white-space', 'nowrap');
    await expect(page.getByRole('checkbox').first()).toBeVisible();
    await page.goto('/admin/roles');
    await expect(page.getByRole('cell', { name: '机构管理员', exact: true })).toHaveCSS(
      'white-space',
      'nowrap',
    );
    await expect(
      page.locator('.admin-permission-tag').filter({ hasText: 'course.read' }).first(),
    ).toContainText('查看授权课程');
    await page.keyboard.press('Control+k');
    const options = page.getByRole('option');
    await expect(options.first()).toBeVisible();
    const entries = await options.evaluateAll((nodes) =>
      nodes.map((n) => ({
        name: n.getAttribute('aria-label'),
        title: n.querySelector('span')?.textContent,
        icon: !!n.querySelector('svg'),
      })),
    );
    expect(entries.length).toBeGreaterThan(2);
    for (const option of entries) {
      expect(option.name?.trim()).toBeTruthy();
      expect(option.title).toBe(option.name);
      expect(option.icon).toBe(true);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  });
}
test('教学预览保留一个课时标题并展示作业发布状态', async ({ page }) => {
  await login(page, 'teacher');
  await page.goto('/courses/course-math');
  await expect(page.getByRole('button', { name: '编辑课程' })).toHaveClass(/ant-btn-primary/);
  await expect(page.getByRole('button', { name: '下架课程' })).toHaveClass(/ant-btn-dangerous/);
  await expect(page.locator('.course-detail-summary .ant-progress')).toHaveCount(0);
  const lesson = page.locator('.lesson-view');
  await expect(lesson.getByRole('heading', { name: '函数的概念与性质', exact: true })).toHaveCount(1);
  await expect(lesson.getByRole('heading', { name: '学习方法' })).toBeVisible();
  await page.goto('/assignments');
  await expect(page.getByRole('columnheader', { name: '提交版本数 / 应交人数' })).toBeVisible();
  await expect(page.locator('.assignment-status').first()).toBeVisible();
  await expect(page.locator('.assignment-status').filter({ hasText: '已提交' })).toHaveCount(0);
});
