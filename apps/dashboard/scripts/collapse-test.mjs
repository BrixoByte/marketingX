import { chromium } from "playwright";
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
await page.goto("http://localhost:5173/", { waitUntil: "networkidle" });
if (await page.locator('input[type="email"]').isVisible()) {
  await page.fill('input[type="email"]', "marketingxtest@gmail.com");
  await page.fill('input[type="password"]', "testpass123");
  await page.click('button[type="submit"]');
  await page.waitForTimeout(2500);
}
await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
await page.waitForTimeout(4000);
await page.screenshot({ path: "../../../screenshots/dash-home-dark.png" });

const capText = await page.evaluate(() => document.body.innerText.match(/originals today/) ? "cap-rendered" : "cap-missing");
console.log("cap check:", capText);
// posts page
await page.click('a[href="/posts"]');
await page.waitForTimeout(1200);
await page.screenshot({ path: "../../../screenshots/dash-posts-dark.png" });

// collapse sidebar
await page.click('button[aria-label="collapse sidebar"]');
await page.waitForTimeout(500);
await page.screenshot({ path: "../../../screenshots/dash-collapsed-dark.png" });
console.log("done");
await browser.close();
