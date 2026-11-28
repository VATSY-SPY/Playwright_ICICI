import type { Page } from 'playwright';

export async function pauseForPageVisibility(page: Page): Promise<void> {
  await page.waitForTimeout(2_000);
}
