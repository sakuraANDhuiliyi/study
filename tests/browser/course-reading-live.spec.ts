import { test, expect } from '@playwright/test';

for (const [width, height] of [
  [1440, 900],
  [390, 844],
]) {
  test(`课程连续阅读、非模态笔记和成员隐私 · ${width}px`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const memberRequests: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/courses/course-math/members')) memberRequests.push(request.url());
    });
    await page.setViewportSize({ width, height });
    const login = await page.request.post('/api/auth/login', {
      data: { username: 'student', password: process.env.DEV_SEED_PASSWORD },
    });
    expect(login.status()).toBe(201);
    const path = '/courses/course-math';
    const response = await page.request.get('/api' + path);
    expect(response.ok()).toBe(true);
    const course: { chapters: { lessons: { id: string; title: string }[] }[] } = await response.json();
    const lessons = course.chapters.flatMap((chapter) => chapter.lessons);
    expect(lessons.length).toBeGreaterThan(1);
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto(path);
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
      const title = page.locator('.lesson-view h2[tabindex]');
      await expect(title).toHaveText(lessons[0].title);
      const directory = page.getByRole('button', { name: /^课程目录/ });
      if (width === 390) {
        await expect(directory).toHaveAttribute('aria-expanded', 'false');
        await expect(page.locator('.lesson-content')).toBeInViewport();
        await expect(page.locator('.lesson-sidebar')).toBeHidden();
        await directory.press('Enter');
        await expect(directory).toHaveAttribute('aria-expanded', 'true');
        await expect(page.locator('.lesson-link[aria-current="step"]')).toHaveText(lessons[0].title);
        await directory.press('Enter');
      } else {
        await expect(directory).toBeHidden();
        await expect(page.locator('.lesson-sidebar')).toBeVisible();
      }
      await expect(page.getByRole('tab', { name: '课程成员' })).toHaveCount(0);
      await expect(page.locator('.course-detail-summary')).not.toContainText('位成员');
      const navigation = page.getByRole('navigation', { name: '连续学习' });
      const previous = navigation.getByRole('button', { name: /^上一节/ });
      const next = navigation.getByRole('button', { name: /^下一节/ });
      await expect(previous).toBeDisabled();
      await expect(next).toContainText(lessons[1].title);
      const note = page.getByRole('button', { name: '我的课时笔记', exact: true });
      await note.click();
      const inline = page.getByRole('dialog', { name: '私人课时笔记' });
      await expect(inline).toHaveAttribute('aria-modal', 'false');
      const body = inline.getByRole('textbox', { name: '笔记内容' });
      await body.fill('只验证离开保护，本段不提交。');
      const confirmLeave = page.waitForEvent('dialog').then(async (dialog) => {
        expect(dialog.type()).toBe('confirm');
        await dialog.dismiss();
      });
      await Promise.all([confirmLeave, page.getByRole('link', { name: /返回课程列表/ }).click()]);
      await expect(page).toHaveURL(new RegExp(path + '$'));
      await expect(body).toHaveValue('只验证离开保护，本段不提交。');
      await next.click();
      await page.getByRole('button', { name: '继续编辑', exact: true }).click();
      await expect(body).toHaveValue('只验证离开保护，本段不提交。');
      await next.click();
      await page.getByRole('button', { name: '放弃修改', exact: true }).click();
      await expect(title).toHaveText(lessons[1].title);
      await expect(title).toBeInViewport();
      await expect(inline).toHaveCount(0);
      await previous.press('Enter');
      await expect(title).toHaveText(lessons[0].title);
      const last = lessons[lessons.length - 1];
      await page.goto(path + '?lesson=' + encodeURIComponent(last.id));
      await expect(title).toHaveText(last.title);
      await expect(next).toBeDisabled();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
    }
    expect(memberRequests).toEqual([]);
    expect(errors).toEqual([]);
  });
}
