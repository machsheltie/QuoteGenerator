// Phone-preview check for the quote generator (bead alc-h15).
//
//   node scripts/mobile-check.mjs
//
// Builds the app, serves dist/ on localhost (vite preview), fills a quote,
// opens the preview and checks, in headless Chromium:
//   375px:  the AMOUNT column lies inside the viewport, and the page has no
//           horizontal scroll (scrollWidth <= innerWidth).
//   1280px: the preview is at scale 1 and lies inside its container.
// Exits 0 only when every check holds. Local only: non-localhost requests are
// blocked.
import { chromium } from "playwright";
import { build, preview } from "vite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const checks = [];
const check = (name, ok, detail) => {
  checks.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  [" + detail + "]" : ""}`);
};

async function openPreview(context, baseUrl, width) {
  const page = await context.newPage();
  await page.setViewportSize({ width, height: 800 });
  await page.goto(baseUrl);
  await page.getByPlaceholder("Customer name").fill("Mobile Check Customer");
  await page.getByPlaceholder("Service description").first().fill("Mowing and edging");
  await page.getByPlaceholder("0.00").first().fill("40");
  await page.getByRole("button", { name: "PREVIEW" }).click();
  const preview = page.getByTestId("quote-preview");
  await preview.waitFor();
  // let the ResizeObserver settle
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-testid="preview-scaled"]');
    return el && el.style.transform.startsWith("scale(");
  });
  await page.waitForTimeout(200);
  return page;
}

let exitCode = 1;
let browser;
let previewServer;
try {
  await build({ root, logLevel: "warn" });
  previewServer = await preview({
    root,
    preview: { host: "127.0.0.1", port: 4392, strictPort: false, open: false },
  });
  const baseUrl = previewServer.resolvedUrls.local[0];
  browser = await chromium.launch();
  const context = await browser.newContext();
  await context.route("**/*", (route) =>
    /^(http:\/\/(127\.0\.0\.1|localhost)[:/]|blob:|data:|about:)/.test(route.request().url())
      ? route.continue()
      : route.abort()
  );

  // ---- 375px phone ----
  {
    const page = await openPreview(context, baseUrl, 375);
    const m = await page.evaluate(() => {
      const amount = [...document.querySelectorAll('[data-testid="quote-preview"] *')].find(
        (e) => e.children.length === 0 && e.textContent.trim() === "AMOUNT"
      );
      const r = amount.getBoundingClientRect();
      const fit = document.querySelector('[data-testid="preview-fit"]').getBoundingClientRect();
      const inner = document.querySelector('[data-testid="preview-scaled"]').getBoundingClientRect();
      return {
        left: r.left, right: r.right, innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        fitHeight: fit.height, innerHeight: inner.height,
      };
    });
    check("375px: AMOUNT column inside the viewport", m.left >= 0 && m.right <= m.innerWidth, `left ${m.left.toFixed(1)}, right ${m.right.toFixed(1)}, innerWidth ${m.innerWidth}`);
    check("375px: no horizontal page scroll", m.scrollWidth <= m.innerWidth, `scrollWidth ${m.scrollWidth}, innerWidth ${m.innerWidth}`);
    check("375px: wrapper is as tall as the scaled quote (nothing clipped)", Math.abs(m.fitHeight - m.innerHeight) <= 2, `wrapper ${m.fitHeight.toFixed(1)}, quote ${m.innerHeight.toFixed(1)}`);
    await page.close();
  }

  // ---- 1280px desktop ----
  {
    const page = await openPreview(context, baseUrl, 1280);
    const m = await page.evaluate(() => {
      const inner = document.querySelector('[data-testid="preview-scaled"]');
      const fit = document.querySelector('[data-testid="preview-fit"]').getBoundingClientRect();
      const r = inner.getBoundingClientRect();
      return {
        transform: inner.style.transform, left: r.left, right: r.right,
        fitLeft: fit.left, fitRight: fit.right,
      };
    });
    check("1280px: preview at scale 1", m.transform === "scale(1)", m.transform);
    check("1280px: preview inside its container", m.left >= m.fitLeft - 0.5 && m.right <= m.fitRight + 0.5, `quote ${m.left.toFixed(1)}-${m.right.toFixed(1)}, container ${m.fitLeft.toFixed(1)}-${m.fitRight.toFixed(1)}`);
    await page.close();
  }

  const failed = checks.filter((c) => !c.ok);
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
  exitCode = failed.length === 0 ? 0 : 1;
  console.log(exitCode === 0 ? "RESULT: PASS" : "RESULT: FAIL");
} catch (err) {
  console.log(`ERROR: ${err && err.stack ? err.stack : err}`);
} finally {
  try { await browser?.close(); } catch {}
  try { await previewServer?.close(); } catch {}
  process.exit(exitCode);
}
