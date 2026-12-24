import { expect, type Locator, type Page } from "@playwright/test";

/** A suggested tool, after opening "More" when it isn't among the first ones. */
export async function offered(page: Page, id: string): Promise<Locator> {
  const button = page.getByTestId("tool-" + id);
  const more = page.getByTestId("more-actions");
  await expect(button.or(more).first()).toBeVisible();
  if (!(await button.count())) await more.click();
  await expect(button).toBeVisible();
  return button;
}
