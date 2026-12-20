import { expect, test, type Page } from '@playwright/test';
import { engineeringModules } from '../../apps/api/src/academics/academics.modules-engineering';
import { runSqlLab } from '../../apps/api/src/academics/sql-lab';
import type { LearningRecord } from '../../apps/web/src/components/academics/types';

const lab = engineeringModules.find((module) => module.id === 'sql-lab')!;
const student = {
  id: 'sql-test-student',
  name: '实验同学',
  username: 'student',
  organizationId: 'sql-test',
  accountMode: 'ORGANIZATION',
  role: 'STUDENT',
  roles: ['STUDENT'],
  permissions: ['learning.use'],
};

// Use the actual SQL teaching dataset and evaluator. Persistence and identity stay in this test.
async function openLab(page: Page) {
  const records: LearningRecord[] = [];
  const requests: { values: Record<string, unknown>; title?: string }[] = [];
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/auth/me') return route.fulfill({ json: { user: student, csrfToken: 'test-sql' } });
    if (path === '/api/platform') return route.fulfill({ json: { name: '知学' } });
    if (path === '/api/academics/modules/sql-lab') return route.fulfill({ json: lab });
    if (path === '/api/academics/modules/sql-lab/evaluate') {
      const body = route.request().postDataJSON();
      requests.push(body);
      try {
        const result = await runSqlLab(body.values);
        const now = new Date().toISOString();
        const record: LearningRecord = {
          id: 'sql-record-' + requests.length,
          moduleId: lab.id,
          title: body.title ?? lab.title,
          values: body.values,
          result,
          status: 'COMPLETED',
          revision: 1,
          notes: '',
          createdAt: now,
          updatedAt: now,
        };
        records.push(record);
        return route.fulfill({ status: 201, json: { result, record } });
      } catch (error) {
        return route.fulfill({ status: 400, json: { message: (error as Error).message } });
      }
    }
    if (path === '/api/academics/records')
      return route.fulfill({ json: { items: records, total: records.length } });
    return route.fulfill({ json: { items: [], total: 0 } });
  });
  await page.goto('/academics/modules/sql-lab');
  const editor = page.getByLabel('SQL查询', { exact: true });
  await expect(editor).toHaveValue(String(lab.defaultValues.query));
  return { editor, requests, run: page.getByRole('button', { name: '运行并保存结果', exact: true }) };
}

test('桌面 SQL 工作台展示完整任务，Ctrl+Enter 通过表单校验后仅保存一次并显示查询表', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { editor, requests, run } = await openLab(page);
  await expect(run).toBeInViewport({ ratio: 1 });
  await expect(editor).toHaveCSS('font-family', /monospace/);
  await expect(page.getByText('⌘Enter / Ctrl+Enter 运行')).toBeVisible();
  const selected = page.locator('.academic-fields .ant-select-selection-item');
  expect(await selected.evaluate((item) => item.scrollWidth <= item.clientWidth + 1)).toBe(true);

  await editor.fill('');
  await editor.press('Control+Enter');
  await expect(page.getByText('请填写SQL查询')).toBeVisible();
  expect(requests).toHaveLength(0);
  await page.getByLabel('本次记录标题（可选）').fill('成绩排序');
  await editor.fill(String(lab.defaultValues.query));
  await editor.press('End');
  await editor.press('Enter');
  await expect(editor).toHaveValue(String(lab.defaultValues.query) + '\n');
  expect(requests).toHaveLength(0);
  await editor.press('Control+Enter');

  const table = page.getByRole('region', { name: '查询结果，可横向滚动', exact: true });
  await expect(table.getByRole('row')).toHaveCount(5);
  await expect(table).toBeInViewport({ ratio: 1 });
  await expect(table.locator('tbody tr')).toHaveText(['Dana95', 'Alice92', 'Chen88', 'Faye81']);
  await expect(page.getByRole('region', { name: 'SQL 执行结果', exact: true })).toBeFocused();
  expect(requests).toEqual([
    { title: '成绩排序', values: { ...lab.defaultValues, query: String(lab.defaultValues.query) + '\n' } },
  ]);
  const details = page.locator('.sql-result-details');
  await expect(details.getByText('查询范围', { exact: true })).toBeHidden();
  await details.locator('summary').click();
  await expect(details.getByText('查询范围', { exact: true })).toBeVisible();
});

test('手机 SQL 工作区优先展示，⌘Enter 保留失败输入并可看到未匹配结果', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { editor, requests } = await openLab(page);
  await expect(editor).toBeInViewport({ ratio: 1 });
  const guidance = page.getByRole('heading', { name: '学习目标', exact: true });
  const workspace = page.getByRole('tab', { name: '动手练习', exact: true });
  expect((await guidance.boundingBox())!.y).toBeGreaterThan((await workspace.boundingBox())!.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  await editor.fill('SELECT');
  await editor.press('Meta+Enter');
  await expect(page.getByText('本次练习未完成')).toBeVisible();
  await expect(editor).toHaveValue('SELECT');
  await editor.fill('SELECT name FROM students LIMIT 1');
  await editor.press('Meta+Enter');
  const table = page.getByRole('region', { name: '查询结果，可横向滚动', exact: true });
  await expect(table.getByRole('row')).toHaveCount(2);
  await expect(table).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('region', { name: 'SQL 执行结果', exact: true })).toBeFocused();
  await expect(page.locator('.sql-result .academic-result-summary')).toBeInViewport({ ratio: 1 });
  await expect(
    page.locator('.sql-result .academic-metrics > div').filter({ hasText: '任务是否匹配' }),
  ).toContainText('否');
  await expect(page.locator('summary .sql-warning')).toHaveText('逐项核对');
  expect(requests.map((request) => request.values.query)).toEqual([
    'SELECT',
    'SELECT name FROM students LIMIT 1',
  ]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
