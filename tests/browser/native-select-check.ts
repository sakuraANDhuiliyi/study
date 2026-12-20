import { expect, type Locator, type Page } from '@playwright/test';

export async function checkNativeIndicator(page: Page, select: Locator) {
  const indicator = select.locator('..').locator('.native-select-indicator');
  await expect(select).toHaveCSS('appearance', 'none');
  await expect(select).toHaveCSS('background-image', 'none');
  await expect(indicator).toBeVisible();
  await expect(indicator.locator('svg')).toHaveCount(1);
  await expect(indicator).toHaveCSS('pointer-events', 'none');
  await select.scrollIntoViewIfNeeded();
  expect(
    await select.evaluate((el) => {
      const box = el.getBoundingClientRect();
      return document.elementFromPoint(box.right - 12, box.y + box.height / 2) === el;
    }),
  ).toBe(true);
  await page.emulateMedia({ forcedColors: 'active' });
  await expect(select).toHaveCSS('appearance', 'auto');
  await expect(select).toHaveCSS('background-image', 'none');
  await expect(indicator).toBeHidden();
  await page.emulateMedia({ forcedColors: 'none' });
}
