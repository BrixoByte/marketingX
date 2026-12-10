import { chromium } from "playwright";
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 375, height: 700 } });
const page = await ctx.newPage();
await page.goto("http://localhost:5173", { waitUntil: "networkidle" });
if (await page.locator('input[type="email"]').isVisible().catch(() => false)) {
  await page.fill('input[type="email"]', "marketingxtest@gmail.com");
  await page.fill('input[type="password"]', "testpass123");
  await page.click('button[type="submit"]');
  await page.waitForTimeout(2000);
}
await page.waitForTimeout(1200);
const offenders = await page.evaluate(() => {
  const out = [];
  document.querySelectorAll("*").forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width > 375 || r.right > 376) {
      out.push({ tag: el.tagName, cls: (el.className?.toString() ?? "").slice(0, 80), width: Math.round(r.width), right: Math.round(r.right) });
    }
  });
  return out.slice(0, 12);
});
console.log(JSON.stringify(offenders, null, 1));
await browser.close();
