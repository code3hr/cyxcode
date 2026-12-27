import { test, expect } from "../fixtures"
import { promptSelector } from "../selectors"
import { dirPath } from "../utils"

test("project route redirects to /session", async ({ page, directory, slug }) => {
  await page.goto(dirPath(directory))

  await expect(page).toHaveURL(new RegExp(`/${slug}/session`))
  await expect(page.locator(promptSelector)).toBeVisible()
})

test("an address without a page leads home", async ({ page }) => {
  await page.goto("/foo/bar/baz")

  await expect(page).toHaveURL(/\/$/)
  await expect(page.locator("main")).not.toBeEmpty()
})

test("a session that is gone is told and leads to a new one", async ({ page, directory, slug }) => {
  await page.goto(`${dirPath(directory)}/session/ses_gone`)

  await expect(page.getByText("This session no longer exists")).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/${slug}/session$`))
  await expect(page.locator(promptSelector)).toBeVisible()
})

test("the review panel reaches the edge of a small window", async ({ page, gotoSession }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await gotoSession()

  const panel = page.locator("#review-panel")
  if ((await panel.getAttribute("aria-hidden")) === "true") await page.keyboard.press("ControlOrMeta+Shift+R")
  await expect
    .poll(() => panel.evaluate((el) => Math.round(el.parentElement!.getBoundingClientRect().right - el.getBoundingClientRect().right)))
    .toBe(0)
})

test("a project folder that is gone is told and leads home", async ({ page, directory }) => {
  await page.goto(dirPath(`${directory}-gone`))

  await expect(page.getByText("Folder not found").first()).toBeVisible()
  await expect(page).toHaveURL(/\/$/)
})
