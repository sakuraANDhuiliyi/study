import { expect, test, type Page } from '@playwright/test';
import { localGradingReview } from '../helpers/grading-fixture';

test.skip(!localGradingReview(), '真实学习流程需要本机隔离的种子数据库与服务');

async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
}

for (const width of [390, 1440])
  for (const mode of ['dark', 'light'] as const) {
    test(`练习失败反馈、错题作答对照和已公开考试成绩 · ${width}px ${mode}`, async ({ page }) => {
      test.setTimeout(90000);
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.emulateMedia({ colorScheme: mode });
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      expect(
        (
          await page.request.post('/api/auth/login', {
            data: { username: 'student', password: process.env.DEV_SEED_PASSWORD },
          })
        ).status(),
      ).toBe(201);
      await page.goto('/practice?courseId=course-python');
      const start = page.getByRole('button', { name: '开始练习', exact: true });
      await expect(start).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-theme', mode);
      const previous = page.locator('a[href="/practice/demo-practice-history"]');
      await expect(previous).toContainText('正确率 50%');
      await expect(previous).toContainText('高等数学');
      if (width === 1440)
        expect(await start.evaluate((e) => e.getBoundingClientRect().bottom)).toBeLessThanOrEqual(900);
      const response = page.waitForResponse(
        (r) => r.url().endsWith('/api/practice') && r.request().method() === 'POST',
      );
      await start.click();
      expect((await response).status()).toBe(400);
      await expect(page.locator('.practice-config [role="alert"]')).toContainText(
        '没有符合条件且已开放练习的题目',
      );
      await fits(page);
      await page.getByRole('tab', { name: '我的错题本' }).click();
      const row =
        width === 390
          ? page.getByRole('list', { name: '错题列表' }).getByRole('listitem').first()
          : page.locator('tr.ant-table-row').first();
      await expect(row.getByRole('button', { name: '重新练习' })).toBeVisible();
      await expect(row.getByRole('link', { name: 'AI 复盘' })).toBeVisible();
      await expect(row.getByRole('button', { name: /标为掌握|继续巩固/ })).toBeVisible();
      await fits(page);
      if (width === 390) {
        await expect(page.getByRole('table')).toHaveCount(0);
        for (const control of await row.locator('button,a').all())
          expect(await control.evaluate((e) => e.getBoundingClientRect().right)).toBeLessThanOrEqual(width);
      }
      await row.getByRole('link', { name: 'AI 复盘' }).click();
      const answers = page.locator('.ai-quick-answers').first();
      await expect(answers.locator('dd').first()).toHaveText('B');
      await expect(answers.locator('dd').nth(1)).toHaveText('A');
      await page.getByRole('button', { name: '取消全选' }).click();
      await expect(page.getByText('已选 0 / 10 道', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: '全选本页' }).click();
      await expect(page.getByRole('checkbox').first()).toBeChecked();
      await fits(page);
      await page.goto('/exams');
      const history =
        width === 390
          ? page
              .getByRole('list', { name: '考试列表' })
              .getByRole('listitem')
              .filter({ hasText: '第 2 周 · SQL 基础测验' })
          : page.locator('tr.ant-table-row').filter({ hasText: '第 2 周 · SQL 基础测验' });
      await expect(history).toContainText('已发布成绩 100 分');
      await expect(history).toContainText('已结束');
      await expect(history).toContainText('高等数学');
      await expect(history.getByRole('link', { name: '查看考试' })).toBeVisible();
      if (width === 390) await expect(page.getByRole('table')).toHaveCount(0);
      const examStatus = page.getByRole('combobox', { name: '考试状态筛选' });
      await examStatus.press('ArrowDown');
      await expect(examStatus).toHaveAttribute('aria-expanded', 'true');
      await page.locator('.ant-select-dropdown:visible').getByText('已结束', { exact: true }).click();
      await expect(history).toBeVisible();
      await expect(page.getByRole('link', { name: '数据库基础 · 阶段测验' })).toHaveCount(0);
      await fits(page);
      expect(errors).toEqual([]);
    });
  }
