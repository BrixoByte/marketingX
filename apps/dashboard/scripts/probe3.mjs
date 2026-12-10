import { chromium } from "playwright";
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1159, height: 710 } });
const page = await ctx.newPage();
await page.goto("http://localhost:5173/", { waitUntil: "networkidle" });
if (await page.locator('input[type="email"]').isVisible()) {
  await page.fill('input[type="email"]', "marketingxtest@gmail.com");
  await page.fill('input[type="password"]', "testpass123");
  await page.click('button[type="submit"]');
  await page.waitForSelector("text=queue", { timeout: 10000 });
  await page.waitForTimeout(1500);
}
await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
await page.locator("button", { hasText: /^edit$/ }).first().click();
await page.waitForTimeout(600);
const info = await page.evaluate(() => {
  const overlay = document.querySelector(".fixed.inset-0.z-40.flex");
  if (!overlay) return "not found";
  const cs = getComputedStyle(overlay);
  const r = overlay.getBoundingClientRect();
  // find all elements with class fixed anywhere
  const allFixed = [...document.querySelectorAll(".fixed")].map((el) => ({
    cls: el.className.toString().slice(0, 60),
    top: Math.round(el.getBoundingClientRect().top),
    pos: getComputedStyle(el).position,
  }));
  return {
    overlayComputed: { position: cs.position, top: cs.top, left: cs.left, right: cs.right, bottom: cs.bottom, inset: cs.inset, margin: cs.margin, display: cs.display },
    rect: { top: r.top, left: r.left, width: r.width, height: r.height },
    allFixed,
    viewport: { w: window.innerWidth, h: window.innerHeight },
  };
});
console.log(JSON.stringify(info, null, 1));
await browser.close();
