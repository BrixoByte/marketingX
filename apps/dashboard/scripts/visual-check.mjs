// visual verification: login -> queue screenshots (light/dark, desktop/mobile)
// + horizontal-scroll check at 375px + keyboard focus visibility
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";

const BASE = "http://localhost:5173";
const OUT = new URL("../../../screenshots/", import.meta.url).pathname.replace(/^\/(\w):/, "$1:");
const EMAIL = "marketingxtest@gmail.com";
const PASS = "testpass123";

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch();

async function snap(name, page) {
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });
  console.log("saved", name);
}

// ---------- desktop ----------
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: "networkidle" });

// login flow
if (await page.locator('input[type="email"]').isVisible()) {
  await page.fill('input[type="email"]', EMAIL);
  await page.fill('input[type="password"]', PASS);
  await page.click('button[type="submit"]');
  await page.waitForSelector("text=queue", { timeout: 10000 });
}
await page.waitForTimeout(1500);
await snap("after-queue-light-desktop", page);

// dark mode
await page.evaluate(() => {
  document.documentElement.dataset.theme = "dark";
});
await page.waitForTimeout(400);
await snap("after-queue-dark-desktop", page);

// open editor drawer for shot
const editBtn = page.locator("button", { hasText: /^edit$/ }).first();
if (await editBtn.isVisible().catch(() => false)) {
  await editBtn.click();
  await page.waitForTimeout(600);
  await snap("after-editor-dark", page);
  await page.keyboard.press("Escape");
  await page.click('button[aria-label="close editor"]').catch(() => {});
}

// keyboard focus visibility check
await page.keyboard.press("j");
await page.waitForTimeout(200);
const focusVisible = await page.evaluate(() => {
  const el = document.activeElement;
  if (!el) return "no-active-element";
  const style = getComputedStyle(el);
  return style.outlineWidth !== "0px" ? "focus-ring-visible" : "no-ring";
});
console.log("keyboard focus check:", focusVisible);

// contrast spot-check: muted text on surface (vars are rgb triplets)
const contrast = await page.evaluate(() => {
  function lumFromTriplet(t) {
    const parts = t.trim().split(/\s+/).map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return null;
    const [r, g, b] = parts.map((v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const cs = getComputedStyle(document.body);
  const l1 = lumFromTriplet(cs.getPropertyValue("--text-muted"));
  const l2 = lumFromTriplet(cs.getPropertyValue("--surface"));
  if (l1 === null || l2 === null) return { error: "unparseable tokens" };
  const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  return { ratio: ratio.toFixed(2), passAA: ratio >= 4.5 };
});
console.log("contrast check:", JSON.stringify(contrast));
await ctx.close();

// ---------- mobile 375px ----------
const mctx = await browser.newContext({ viewport: { width: 375, height: 700 } });
const mp = await mctx.newPage();
await mp.goto(BASE, { waitUntil: "networkidle" });
if (await mp.locator('input[type="email"]').isVisible().catch(() => false)) {
  await mp.fill('input[type="email"]', EMAIL);
  await mp.fill('input[type="password"]', PASS);
  await mp.click('button[type="submit"]');
  await mp.waitForTimeout(2000);
}
await mp.waitForTimeout(1200);
await mp.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
await mp.waitForTimeout(300);
await snap("after-queue-dark-mobile375", mp);

const scrollCheck = await mp.evaluate(() => ({
  scrollWidth: document.documentElement.scrollWidth,
  clientWidth: document.documentElement.clientWidth,
  horizontalScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth,
}));
console.log("mobile scroll check:", JSON.stringify(scrollCheck));
await mctx.close();

await browser.close();
console.log("done");
