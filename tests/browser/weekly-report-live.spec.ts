import { expect, test, type Page } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { hashPasswordAsync } from '../../apps/api/src/auth/password';
import type { WeeklyReportData } from '../../apps/web/src/components/analytics/weekly-report';

const base = process.env.WEB_BASE_URL;
const database = new URL(process.env.DATABASE_URL || 'postgresql://localhost/none');
const local = (host: string) => ['localhost', '127.0.0.1', '[::1]'].includes(host);
test.skip(
  !base ||
    !local(new URL(base).hostname) ||
    !local(database.hostname) ||
    !/review/i.test(database.pathname) ||
    process.env.NODE_ENV !== 'test',
  '需要本机生产构建与隔离 review 数据库',
);
test.use({ actionTimeout: 15000, trace: 'off', video: 'off', screenshot: 'off' });

async function reportFor(page: Page, offset: number): Promise<WeeklyReportData> {
  const response = await page.request.get('/api/analytics/weekly-report?weekOffset=' + offset);
  expect(response.status()).toBe(200);
  return response.json();
}
async function checkLayout(page: Page) {
  expect(
    await page.evaluate(() => {
      const outside: string[] = [];
      for (const el of document.querySelectorAll<HTMLElement>(
        '.weekly-report :is(button, a, th, td, li, article)',
      )) {
        const { left, right, width } = el.getBoundingClientRect();
        if (width && (left < -1 || right > innerWidth + 1)) outside.push(el.textContent || '');
      }
      return { overflow: document.documentElement.scrollWidth - innerWidth, outside };
    }),
  ).toEqual({ overflow: 0, outside: [] });
}
async function selectedWeekContrast(page: Page) {
  return page
    .locator('.weekly-week-picker')
    .getByText('本周', { exact: true })
    .evaluate((text) => {
      const context = document.createElement('canvas').getContext('2d')!;
      const ancestors: Element[] = [];
      for (let el: Element | null = text; el; el = el.parentElement) ancestors.unshift(el);
      const paint = (color: string) => {
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
      };
      for (const el of ancestors) paint(getComputedStyle(el).backgroundColor);
      const background = Array.from(context.getImageData(0, 0, 1, 1).data);
      paint(getComputedStyle(text).color);
      const foreground = Array.from(context.getImageData(0, 0, 1, 1).data);
      const luminance = (rgb: number[]) => {
        const [r, g, b] = rgb.slice(0, 3).map((v) => {
          const channel = v / 255;
          return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const values = [luminance(background), luminance(foreground)];
      const ratio = (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
      return { foreground, background, ratio };
    });
}
for (const personal of [false, true])
  for (const width of [390, 1440])
    for (const theme of ['light', 'dark'] as const) {
      const mode = personal ? 'personal' : 'organization';
      test(`学习周报真实读取、切周、导出与存笔记 · ${mode} · ${width}px ${theme}`, async ({ page }) => {
        const db = new PrismaClient();
        const suffix = randomBytes(6).toString('hex');
        const password = randomBytes(18).toString('hex') + 'Aa!';
        let orgId = '',
          userId = '';
        const errors: string[] = [],
          requests: string[] = [];
        page.on('pageerror', (e) => errors.push(e.message));
        page.on('console', (m) => {
          if (m.type() === 'error') errors.push(m.text());
        });
        page.on('request', (r) => requests.push(new URL(r.url()).pathname));
        const artifacts = process.env.UI_ROUND8_ARTIFACTS;
        const name = `weekly-${mode}-${width}-${theme}`;
        const shot = async (state: string) => {
          if (artifacts)
            await page.screenshot({
              path: join(artifacts, name + '-' + state + '.png'),
              animations: 'disabled',
            });
        };
        try {
          await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
          await page.emulateMedia({ colorScheme: theme });
          const org = await db.organization.create({
            data: { name: '周报验收 ' + suffix, kind: personal ? 'PERSONAL' : 'INSTITUTION' },
          });
          orgId = org.id;
          const user = await db.user.create({
            data: {
              name: '周报验收同学',
              username: 'wk_' + suffix,
              passwordHash: await hashPasswordAsync(password),
              organizationId: orgId,
              accountMode: personal ? 'PERSONAL' : 'ORGANIZATION',
              personalOrganizationId: personal ? orgId : null,
              roles: { create: { roleId: 'STUDENT' } },
            },
          });
          userId = user.id;
          const login = await page.request.post('/api/auth/login', {
            data: { username: user.username, password },
            headers: { Origin: base! },
          });
          expect(login.status()).toBe(201);
          const owner = { organizationId: orgId, userId };
          const blank = await reportFor(page, 0);
          const monday = new Date(blank.period.startDate + 'T00:00:00+08:00').getTime();
          const day = 86400000,
            min = 60000;
          const sessions = [
            { minutes: 10, at: monday - 7 * day + 9 * 60 * min },
            { minutes: 25, at: monday - 5 * day + 9 * 60 * min },
            { minutes: 5, at: monday - 2 * day + 17 * 60 * min },
            { minutes: 15, at: Math.min(Date.now() - 1, monday + 12 * 60 * min) },
          ];
          await db.focusSession.createMany({
            data: sessions.map(({ minutes, at }) => ({
              ...owner,
              mode: 'FOCUS',
              status: 'COMPLETED',
              title: '复盘与练习',
              plannedMinutes: minutes,
              actualSeconds: minutes * 60,
              startedAt: new Date(at - minutes * min),
              endedAt: new Date(at),
            })),
          });
          await db.standaloneNote.create({
            data: {
              ...owner,
              title: '上周复盘',
              body: '整理思路',
              createdAt: new Date(monday - 3 * day),
              updatedAt: new Date(monday - 3 * day),
            },
          });
          await db.personalTask.create({
            data: { ...owner, title: '整理本周笔记', dueAt: new Date(Date.now() + day) },
          });
          const current = await reportFor(page, 0),
            previous = await reportFor(page, -1);
          expect(current.metrics.focusMinutes).toEqual({ value: 15, previous: 40, delta: -25 });
          expect(previous.metrics.focusMinutes.value).toBe(40);
          expect(previous.metrics.standaloneNotes.value).toBe(1);
          expect(previous.days.map((d) => d.focusMinutes)).toEqual([10, 0, 25, 0, 0, 5, 0]);
          if (personal && width === 1440) {
            await page.goto('/notes');
            await page.getByRole('link', { name: '学习周报', exact: true }).click();
          } else await page.goto('/analytics');
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
          if (!personal) {
            const overview = page.getByRole('tab', { name: '学习分析' });
            await expect(overview).toHaveAttribute('aria-selected', 'true');
            await expect(page.getByRole('combobox', { name: '课程筛选' })).toBeVisible();
            await page.getByRole('tab', { name: '学习周报' }).click();
          } else {
            await expect(page.getByRole('heading', { name: '学习周报', exact: true })).toBeVisible();
            await expect(page.getByRole('tab', { name: '学习分析' })).toHaveCount(0);
          }
          const focus = page.getByRole('article', { name: '专注时长' });
          await expect(focus).toContainText('15分钟');
          await expect(focus).toContainText('−25 分钟');
          await checkLayout(page);
          await expect(page.getByRole('radio', { name: '本周', exact: true })).toBeChecked();
          const contrast = await selectedWeekContrast(page);
          expect(contrast.background[3]).toBe(255);
          expect(contrast.ratio).toBeGreaterThanOrEqual(4.5);
          await shot('current');
          await page.locator('.weekly-week-picker').getByText('上周', { exact: true }).click();
          await expect(page.getByRole('radio', { name: '上周', exact: true })).toBeChecked();
          await expect(focus).toContainText('40分钟');
          await expect(
            page.getByRole('heading', { name: previous.period.startDate + ' 至 ' + previous.period.endDate }),
          ).toBeVisible();
          const days = page.getByRole('list', { name: '每日专注与学习活动' }).getByRole('listitem');
          await expect(days).toHaveCount(7);
          await expect(days.nth(2)).toHaveAccessibleName(new RegExp('专注 25 分钟'));
          const courses = page.getByRole('region', { name: '课程学习' });
          if (personal) {
            await expect(courses).toHaveCount(0);
            expect(requests).not.toContain('/api/analytics');
            expect(requests).not.toContain('/api/courses');
          } else {
            await expect(courses.getByRole('row', { name: /平均成绩/ })).toContainText('暂无样本');
            await expect(page.getByRole('region', { name: '下一步建议' }).getByRole('link')).toHaveAttribute(
              'href',
              '/planner',
            );
          }
          await checkLayout(page);
          await shot('previous');
          if (width === 390) {
            await page.getByRole('heading', { name: '七日学习节奏' }).scrollIntoViewIfNeeded();
            await shot('rhythm');
          }
          const downloading = page.waitForEvent('download');
          await page.getByRole('button', { name: '导出周报 .md' }).click();
          const download = await downloading;
          expect(download.suggestedFilename()).toBe('学习周报-' + previous.period.startDate + '.md');
          const markdown = await readFile((await download.path())!, 'utf8');
          expect(markdown).toContain('专注时长：40 分钟');
          expect(markdown).toContain(previous.days[5].date);
          const saving = page.waitForResponse(
            (r) => new URL(r.url()).pathname === '/api/notes/standalone' && r.request().method() === 'POST',
          );
          await page.getByRole('button', { name: '存为独立笔记' }).click();
          expect((await saving).status()).toBe(201);
          const note = await db.standaloneNote.findFirstOrThrow({
            where: { ...owner, category: '学习周报' },
          });
          expect(note.body).toBe(markdown);
          await page.getByRole('link', { name: '查看笔记' }).click();
          await expect(page).toHaveURL(new RegExp('/notes\\?note=' + note.id + '$'));
          const reader = page.getByRole('dialog', { name: note.title, exact: true });
          await expect(reader.getByText(/专注时长：40 分钟/)).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(reader).toHaveCount(0);
          await expect(page).toHaveURL(/\/notes$/);
          await expect(page.locator('main')).toBeFocused();
          await page.goBack();
          await expect(page.getByRole('radio', { name: '上周', exact: true })).toBeChecked();
          await page.locator('.weekly-week-picker').getByText('本周', { exact: true }).click();
          await expect(page.getByRole('radio', { name: '本周', exact: true })).toBeChecked();
          await expect(focus).toContainText('15分钟');
          if (!personal) {
            await page.getByRole('tab', { name: '学习分析' }).click();
            await expect(page.getByRole('combobox', { name: '课程筛选' })).toBeVisible();
          }
          expect(errors).toEqual([]);
          if (artifacts)
            await writeFile(
              join(artifacts, name + '.json'),
              JSON.stringify(
                {
                  mode,
                  width,
                  theme,
                  selectedWeekContrast: contrast,
                  current: current.metrics,
                  previous: previous.metrics,
                  days: previous.days,
                  errors,
                },
                null,
                2,
              ),
            );
        } finally {
          await page.close();
          try {
            if (orgId) {
              await db.$transaction(async (tx) => {
                // The scheduler can enqueue work while this owned organization still exists.
                await tx.$queryRaw`SELECT id FROM "Organization" WHERE id = ${orgId} FOR UPDATE`;
                await tx.backgroundJob.deleteMany({ where: { organizationId: orgId } });
                if (userId) {
                  await tx.focusSession.deleteMany({ where: { userId } });
                  await tx.standaloneNote.deleteMany({ where: { userId } });
                  await tx.personalTask.deleteMany({ where: { userId } });
                  await tx.session.deleteMany({ where: { userId } });
                  await tx.notification.deleteMany({ where: { organizationId: orgId, userId } });
                  await tx.auditLog.deleteMany({ where: { organizationId: orgId } });
                  await tx.userRole.deleteMany({ where: { userId } });
                  await tx.user.delete({ where: { id: userId } });
                }
                await tx.organization.delete({ where: { id: orgId } });
              });
            }
          } finally {
            await db.$disconnect();
          }
        }
      });
    }
