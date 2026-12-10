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
const editBtn = page.locator("button", { hasText: /^edit$/ }).first();
await editBtn.click();
await page.waitForTimeout(600);
const chain = await page.evaluate(() => {
  const overlay = document.querySelector(".fixed.inset-0.z-40");
  if (!overlay) return "no overlay";
  const out = [];
  let el = overlay;
  while (el && el !== document.documentElement) {
    const cs = getComputedStyle(el);
    out.push({
      tag: el.tagName,
      cls: (el.className || "").toString().slice(0, 70),
      transform: cs.transform,
      filter: cs.filter,
      willChange: cs.willChange,
      contain: cs.contain,
      perspective: cs.perspective,
      backdropFilter: cs.backdropFilter,
      contentVisibility: cs.contentVisibility,
    });
    el = el.parentElement;
  }
  // also check html/body margins
  const htmlCs = getComputedStyle(document.documentElement);
  const bodyCs = getComputedStyle(document.body);
  return {
    chain: out,
    html: { margin: htmlCs.margin, padding: htmlCs.padding, transform: htmlCs.transform },
    body: { margin: bodyCs.margin, padding: bodyCs.padding },
  };
});
console.log(JSON.stringify(chain, null, 1));
await browser.close();
