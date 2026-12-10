import { chromium } from "playwright";

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1159, height: 710 } });
const page = await ctx.newPage();
await page.goto("http://localhost:5173/", { waitUntil: "networkidle" });

// login if needed
if (await page.locator("input[type=email]").count()) {
  await page.fill("input[type=email]", "marketingxtest@gmail.com");
  await page.fill("input[type=password]", "testpass123");
  await page.click('button[type="submit"]');
  await page.waitForSelector("text=queue", { timeout: 10000 });
  await page.waitForTimeout(1500);
}

await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
await page.waitForTimeout(300);
// open editor
const editBtn = page.locator("button", { hasText: /^edit$/ }).first();
await editBtn.waitFor({ timeout: 10000 });
await editBtn.click();
await page.waitForTimeout(600);

// what element is at the very top strip (y=5) at a few x positions?
const probe = await page.evaluate(() => {
  const out = [];
  for (const [x, y] of [[600, 4], [600, 20], [600, 70], [100, 4], [400, 40]]) {
    const el = document.elementFromPoint(x, y);
    if (!el) { out.push({ x, y, el: null }); continue; }
    const cs = getComputedStyle(el);
    out.push({
      x, y,
      tag: el.tagName,
      cls: (el.className || "").toString().slice(0, 90),
      bg: cs.backgroundColor,
      pos: cs.position,
      z: cs.zIndex,
    });
  }
  // also check: does the backdrop cover full viewport?
  const backdrop = document.querySelector(".fixed.inset-0.z-40");
  const r = backdrop?.getBoundingClientRect();
  return { probes: out, backdropRect: r ? { top: r.top, left: r.left, w: r.width, h: r.height } : null, scrollY: window.scrollY, bodyScrollTop: document.body.scrollTop, htmlScrollTop: document.documentElement.scrollTop };
});
console.log(JSON.stringify(probe, null, 1));
await page.screenshot({ path: "../../../screenshots/editor-debug.png" });
await browser.close();
