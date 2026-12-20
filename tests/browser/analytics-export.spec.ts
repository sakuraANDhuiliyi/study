import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

// The HTTP integration suite verifies live authorization and the CSV renderer.
// Here the selectable courses and downloaded response bytes are controlled independently.
test('学习分析导出使用当前课程，加载和空筛选禁用下载，服务拒绝不会保存文件', async ({ page }) => {
  const courseLoading = Promise.withResolvers<void>();
  const releaseCourse = Promise.withResolvers<void>();
  const courses = [
    { id: 'sql', title: '数据库课程' },
    { id: 'empty', title: '暂无成绩课程' },
  ];
  const exports: URLSearchParams[] = [];
  let downloads = 0;
  let refuse = false;
  page.on('download', () => {
    downloads++;
  });
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const selected = url.searchParams.get('courseId');
    switch (url.pathname) {
      case '/api/auth/me':
        return route.fulfill({
          json: {
            user: {
              id: 'me',
              name: '测试同学',
              username: 'student',
              role: 'STUDENT',
              roles: ['STUDENT'],
              organizationId: 'demo',
              accountMode: 'ORGANIZATION',
              permissions: ['course.read', 'learning.use'],
            },
            csrfToken: 'student-demo',
          },
        });
      case '/api/courses':
        return route.fulfill({ json: { items: courses, total: courses.length } });
      case '/api/analytics': {
        if (selected === 'sql') {
          courseLoading.resolve();
          await releaseCourse.promise;
        }
        const grades =
          selected === 'empty'
            ? []
            : [{ name: selected ? 'SQL 基础测验' : '数学小测', score: selected ? 100 : 80 }];
        return route.fulfill({
          json: {
            hasExportData: !!grades.length,
            metrics: [],
            scoreTrend: grades,
            knowledgePoints: grades.length ? [{ name: '主键', accuracy: 0, correct: 0, total: 1 }] : [],
          },
        });
      }
      case '/api/analytics/export': {
        exports.push(url.searchParams);
        if (refuse) return route.fulfill({ status: 403, json: { message: '本次导出授权已失效' } });
        const csv =
          selected === 'sql'
            ? '"汇总概览","平均成绩","100"\r\n"成绩明细","SQL 基础测验","100"\r\n"知识点掌握度","主键","0%"'
            : '"成绩明细","数学小测","80"';
        return route.fulfill({ contentType: 'text/csv; charset=utf-8', body: Buffer.from('\uFEFF' + csv) });
      }
      case '/api/platform':
        return route.fulfill({ json: { name: '知学' } });
      default:
        return route.fulfill({ json: { items: [], total: 0, unreadCount: 0 } });
    }
  });
  await page.goto('/analytics');
  const toolbar = page.getByRole('group', { name: '学习分析筛选与导出' });
  const button = toolbar.getByRole('button', { name: /导出 CSV/ });
  const select = toolbar.getByRole('combobox', { name: '课程筛选' });
  await expect(button).toBeEnabled();
  await select.click();
  await page.getByText('数据库课程', { exact: true }).click();
  try {
    await courseLoading.promise;
    await expect(button).toBeDisabled();
    expect(exports).toHaveLength(0);
  } finally {
    releaseCourse.resolve();
  }
  await expect(page.getByRole('list', { name: '成绩明细' })).toContainText('SQL 基础测验');
  await expect(page.getByRole('list', { name: '知识点正确率与样本量' })).toContainText('0% (0/1)');
  const file = page.waitForEvent('download');
  await button.click();
  const download = await file;
  expect(download.suggestedFilename()).toBe('learning-analysis.csv');
  const content = await readFile((await download.path())!);
  expect([...content.subarray(0, 3)]).toEqual([239, 187, 191]);
  expect(content.toString()).toContain('SQL 基础测验');
  expect(content.toString()).not.toContain('数学小测');
  expect(Object.fromEntries(exports[0])).toEqual({ courseId: 'sql', format: 'report' });
  refuse = true;
  await button.click();
  await expect(page.getByText('本次导出授权已失效')).toBeVisible();
  await toolbar.getByText('数据库课程', { exact: true }).click();
  await page.getByText('暂无成绩课程', { exact: true }).click();
  await expect(toolbar.getByText('当前筛选暂无可导出数据')).toBeVisible();
  await expect(button).toBeDisabled();
  expect(exports).toHaveLength(2);
  expect(downloads).toBe(1);
});

test('390px多点成绩图仅在图内滚动，隐藏分数说明不撑宽页面', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const grades = Array.from({ length: 6 }, (_, index) => ({
    name: `完整成绩记录-${index + 1}-fdfa229ec61a`,
    score: 60 + index * 7,
  }));
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/auth/me')
      return route.fulfill({
        json: {
          user: {
            id: 'chart-width',
            name: '图表验收学生',
            username: 'chart-width',
            role: 'STUDENT',
            roles: ['STUDENT'],
            organizationId: 'chart-fixture',
            accountMode: 'ORGANIZATION',
            permissions: ['course.read', 'learning.use'],
          },
          csrfToken: 'chart-width-fixture',
        },
      });
    if (path === '/api/analytics')
      return route.fulfill({
        json: {
          hasExportData: true,
          metrics: [],
          scoreTrend: grades,
          knowledgePoints: [],
          courseProgress: [],
          rules: [],
        },
      });
    if (path === '/api/platform') return route.fulfill({ json: { name: '知学' } });
    return route.fulfill({ json: { items: [], total: 0, unreadCount: 0 } });
  });
  for (const mode of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: mode });
    await page.goto('/analytics');
    await expect(page.locator('html')).toHaveAttribute('data-theme', mode);
    const scroller = page.getByRole('region', { name: '已发布成绩，按时间排列' });
    const list = page.getByRole('list', { name: '成绩明细' });
    await expect(list.getByRole('listitem')).toHaveCount(6);
    for (const grade of grades) await expect(list).toContainText(`${grade.name}，${grade.score} 分`);
    expect(await scroller.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await scroller.evaluate((element) => {
      element.scrollLeft = element.scrollWidth;
    });
    expect(await scroller.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await expect(list.getByRole('listitem').last()).toContainText('完整成绩记录-6');
  }
});
