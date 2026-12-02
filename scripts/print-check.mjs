// Print regression check for the quote generator (bead alc-6kp).
//
//   node scripts/print-check.mjs
//
// Builds the app, serves dist/ on localhost (vite preview), fills a quote and
// prints it to PDF with Chromium for BOTH print paths:
//   - "save-as-pdf": the SAVE AS PDF button (handlePrint opens a Blob page)
//   - "ctrl-p":      printing the editor page itself (the .print-only block)
// PDFs are printed with printBackground:false, which is what Chrome's print
// dialog does by default (Background graphics unticked). Each PDF is then read
// back with pdfjs-dist: page count, header colours (rasterised pixels) and text
// positions. Exits 0 only when every check holds. Output is also written to
// .tmp/print-check.txt. Local only: all non-localhost requests are blocked.
import { chromium } from "playwright";
import { build, preview } from "vite";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmpDir = path.join(root, ".tmp");
const pdfDir = path.join(tmpDir, "pdfs");
const pdfjsDir = path.join(root, "node_modules", "pdfjs-dist", "build");
fs.mkdirSync(pdfDir, { recursive: true });

const lines = [];
const log = (s = "") => {
  lines.push(s);
  console.log(s);
};
const checks = [];
const check = (name, ok, detail) => {
  checks.push({ name, ok });
  log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  [" + detail + "]" : ""}`);
};

const LINE_COUNTS = [3, 25];
const SAFE_EDGE_IN = 0.25; // text must stay this far inside the page edge
const rgb = (c) => `rgb(${c.join(",")})`;

// ---------- helpers ----------
const lum = ([r, g, b]) => {
  const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const contrast = (a, b) => {
  const [hi, lo] = lum(a) > lum(b) ? [a, b] : [b, a];
  return (lum(hi) + 0.05) / (lum(lo) + 0.05);
};
const isDarkGreen = ([r, g, b]) => g > r + 25 && g > b + 25 && lum([r, g, b]) < 0.12;
const isLight = (c) => lum(c) > 0.7;
const isDark = (c) => lum(c) < 0.15;

// Count /Type /Page objects (not /Pages) straight from the PDF bytes.
const countPageObjects = (buf) =>
  (buf.toString("latin1").match(/\/Type\s*\/Page(?![a-zA-Z])/g) || []).length;

// ---------- static server for the PDF analyser page ----------
const analyserHtml = `<!doctype html><meta charset="utf-8"><body><script type="module">
import * as pdfjs from "/pdf.mjs";
pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.mjs";
const HEADERS = ["DESCRIPTION", "QTY", "UNITPRICE", "AMOUNT"];
window.analyze = async (b64) => {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const doc = await pdfjs.getDocument({ data: bytes }).promise;
  const S = 3;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const v1 = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const items = tc.items.filter((i) => i.str.trim()).map((i) => {
      const [x, y] = v1.convertToViewportPoint(i.transform[4], i.transform[5]);
      return { str: i.str, x, yBase: y, w: i.width, h: i.height };
    });
    const vp = page.getViewport({ scale: S });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    const W = canvas.width, H = canvas.height;
    const px = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3));
    // header cells: background = most common colour in the label's box, text = farthest colour
    const header = [];
    for (const it of items) {
      const key = it.str.replace(/\\s+/g, "");
      if (!HEADERS.includes(key)) continue;
      const x0 = Math.max(0, Math.floor((it.x - 2) * S)), x1 = Math.min(W, Math.ceil((it.x + it.w + 2) * S));
      const y0 = Math.max(0, Math.floor((it.yBase - it.h) * S)), y1 = Math.min(H, Math.ceil((it.yBase + it.h * 0.3) * S));
      const d = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
      const counts = new Map();
      for (let i = 0; i < d.length; i += 4) {
        const k = d[i] + "," + d[i + 1] + "," + d[i + 2];
        counts.set(k, (counts.get(k) || 0) + 1);
      }
      const bg = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0].split(",").map(Number);
      let far = bg, best = -1;
      for (let i = 0; i < d.length; i += 4) {
        const dist = (d[i] - bg[0]) ** 2 + (d[i + 1] - bg[1]) ** 2 + (d[i + 2] - bg[2]) ** 2;
        if (dist > best) { best = dist; far = [d[i], d[i + 1], d[i + 2]]; }
      }
      header.push({ label: key, bg, text: far });
    }
    // right-most column that has any non-white ink (raster check for clipping)
    const full = ctx.getImageData(0, 0, W, H).data;
    let rightInk = -1;
    for (let x = W - 1; x >= 0 && rightInk < 0; x--)
      for (let y = 0; y < H; y++) {
        const i = (y * W + x) * 4;
        if (full[i] < 250 || full[i + 1] < 250 || full[i + 2] < 250) { rightInk = x; break; }
      }
    pages.push({
      n, width: v1.width, height: v1.height, items, header,
      rightInkPt: rightInk < 0 ? 0 : (rightInk + 1) / S,
      corners: [px(2, 2), px(W - 3, 2), px(2, H - 3), px(W - 3, H - 3)],
    });
  }
  return { numPages: doc.numPages, pages };
};
window.ready = true;
</script>`;

const pdfServer = http.createServer((req, res) => {
  const send = (type, body) => {
    res.writeHead(200, { "content-type": type });
    res.end(body);
  };
  if (req.url === "/") return send("text/html", analyserHtml);
  if (req.url === "/pdf.mjs" || req.url === "/pdf.worker.mjs")
    return send("text/javascript", fs.readFileSync(path.join(pdfjsDir, req.url.slice(1))));
  res.writeHead(404);
  res.end();
});

// ---------- driving the app ----------
async function fillQuote(page, n) {
  await page.getByPlaceholder("Customer name").fill("Print Check Customer");
  await page.getByPlaceholder("Street address, city").fill("123 Test Lane, Louisville, KY 40202");
  for (let i = 1; i < n; i++) await page.getByRole("button", { name: "+ ADD ITEM" }).click();
  for (let i = 0; i < n; i++) {
    await page
      .getByPlaceholder("Service description")
      .nth(i)
      .fill(`Service line ${String(i + 1).padStart(2, "0")} mowing and edging`);
    await page.getByPlaceholder("0.00").nth(i).fill(String(40 + i));
  }
}

const PDF_OPTS = { preferCSSPageSize: true, printBackground: false };

async function printPdf(context, baseUrl, pathName, n) {
  const page = await context.newPage();
  // The app autosaves its draft (alc-93k) and every page here shares one
  // browser context, so start each scenario from an empty localStorage, as a
  // first visit would.
  await page.addInitScript(() => {
    try {
      localStorage.clear();
    } catch {
      /* storage blocked: nothing to clear */
    }
  });
  await page.goto(baseUrl);
  await fillQuote(page, n);
  let buf;
  if (pathName === "ctrl-p") {
    buf = await page.pdf(PDF_OPTS);
  } else {
    const [popup] = await Promise.all([
      page.waitForEvent("popup"),
      page.getByRole("button", { name: "SAVE AS PDF" }).click(),
    ]);
    await popup.waitForLoadState("load");
    buf = await popup.pdf(PDF_OPTS);
  }
  fs.writeFileSync(path.join(pdfDir, `${pathName}-${n}-lines.pdf`), buf);
  return buf;
}

const isRow = (i) => /^Service line \d+/.test(i.str.trim());

function evaluatePdf(pathName, n, buf, analysis) {
  const tag = `${pathName} / ${n} lines`;
  const pagesInBytes = countPageObjects(buf);
  const expectPages = n <= 3 ? 1 : 2;
  log(`-- ${tag}: pdfjs pages=${analysis.numPages}, /Type /Page objects=${pagesInBytes}`);
  check(
    `${tag}: exactly ${expectPages} page(s)`,
    analysis.numPages === expectPages && pagesInBytes === expectPages,
    `pages=${analysis.numPages}, byte-count=${pagesInBytes}`,
  );
  const first = analysis.pages[0];
  check(
    `${tag}: page size is US Letter`,
    Math.abs(first.width - 612) < 1 && Math.abs(first.height - 792) < 1,
    `${first.width.toFixed(0)}x${first.height.toFixed(0)}pt`,
  );

  // header legibility on the first page (the table header is always there)
  const labels = first.header.map((h) => h.label).sort().join(",");
  check(
    `${tag}: header row has DESCRIPTION, QTY, UNIT PRICE, AMOUNT`,
    labels === "AMOUNT,DESCRIPTION,QTY,UNITPRICE",
    labels,
  );
  for (const h of first.header) {
    const ratio = contrast(h.bg, h.text);
    const ok =
      ratio >= 4.5 && ((isDarkGreen(h.bg) && isLight(h.text)) || (isLight(h.bg) && isDark(h.text)));
    check(
      `${tag}: header "${h.label}" legible`,
      ok,
      `background ${rgb(h.bg)}, text ${rgb(h.text)}, contrast ${ratio.toFixed(2)}:1`,
    );
  }
  // paper must stay white (print-color-adjust must not print the page background)
  const allCorners = analysis.pages.flatMap((p) => p.corners);
  check(
    `${tag}: paper corners stay white (all pages)`,
    allCorners.every((c) => c.every((v) => v >= 250)),
    allCorners.map(rgb).join(" "),
  );

  // nothing cut off at the right edge
  const pageW = first.width;
  const limit = pageW - SAFE_EDGE_IN * 72;
  let maxRight = 0;
  let worst = "";
  for (const p of analysis.pages)
    for (const it of p.items) {
      if (it.x + it.w > maxRight) {
        maxRight = it.x + it.w;
        worst = it.str.trim();
      }
    }
  const maxInkRight = Math.max(...analysis.pages.map((p) => p.rightInkPt));
  check(
    `${tag}: all text inside the page (>= ${SAFE_EDGE_IN}in from right edge)`,
    maxRight <= limit,
    `right-most text "${worst}" ends at ${(maxRight / 72).toFixed(2)}in of ${(pageW / 72).toFixed(2)}in`,
  );
  check(
    `${tag}: no ink touches the right page edge`,
    maxInkRight <= pageW - 2,
    `right-most ink at ${(maxInkRight / 72).toFixed(2)}in of ${(pageW / 72).toFixed(2)}in`,
  );
  const amountItems = analysis.pages.flatMap((p) => p.items.filter((i) => /^\$[\d,]+\.\d\d$/.test(i.str.trim())));
  const amountRight = Math.max(...amountItems.map((i) => i.x + i.w));
  check(
    `${tag}: AMOUNT column text inside the page`,
    amountItems.length >= n && amountRight <= limit,
    `${amountItems.length} money cells, right-most ends at ${(amountRight / 72).toFixed(2)}in`,
  );

  if (n > 3) {
    const last = analysis.pages[analysis.pages.length - 1];
    const rowsOnLast = last.items.filter(isRow).length;
    const totalPage = analysis.pages.find((p) => p.items.some((i) => i.str.trim() === "TOTAL"));
    const rowsPerPage = analysis.pages.map((p) => p.items.filter(isRow).length);
    check(
      `${tag}: TOTAL is on the last page and not alone there`,
      totalPage?.n === last.n && rowsOnLast >= 1,
      `line rows per page=[${rowsPerPage.join(",")}], TOTAL on page ${totalPage?.n}`,
    );
  }
}

// ---------- main ----------
let exitCode = 1;
let browser;
let previewServer;
try {
  log(`print-check ${new Date().toISOString()}  (printBackground:false, preferCSSPageSize:true)`);
  await build({ root, logLevel: "warn" });
  previewServer = await preview({
    root,
    preview: { host: "127.0.0.1", port: 4391, strictPort: false, open: false },
  });
  const baseUrl = previewServer.resolvedUrls.local[0];
  await new Promise((r) => pdfServer.listen(0, "127.0.0.1", r));
  const analyserUrl = `http://127.0.0.1:${pdfServer.address().port}/`;
  log(`serving dist at ${baseUrl}; analyser at ${analyserUrl}`);

  browser = await chromium.launch();
  const context = await browser.newContext();
  // local only: nothing but localhost, blob: and data: may load (blocks the Google Fonts @import)
  await context.route("**/*", (route) => {
    const u = route.request().url();
    return /^(http:\/\/(127\.0\.0\.1|localhost)[:/]|blob:|data:|about:)/.test(u)
      ? route.continue()
      : route.abort();
  });
  const analyser = await context.newPage();
  await analyser.goto(analyserUrl);
  await analyser.waitForFunction(() => window.ready === true);

  for (const pathName of ["save-as-pdf", "ctrl-p"]) {
    for (const n of LINE_COUNTS) {
      const buf = await printPdf(context, baseUrl, pathName, n);
      const analysis = await analyser.evaluate((b64) => window.analyze(b64), buf.toString("base64"));
      evaluatePdf(pathName, n, buf, analysis);
    }
  }

  const failed = checks.filter((c) => !c.ok);
  log("");
  log(`${checks.length - failed.length}/${checks.length} checks passed`);
  exitCode = failed.length === 0 ? 0 : 1;
  log(exitCode === 0 ? "RESULT: PASS" : "RESULT: FAIL");
} catch (err) {
  log(`ERROR: ${err && err.stack ? err.stack : err}`);
  exitCode = 1;
} finally {
  try {
    await browser?.close();
  } catch {}
  try {
    await previewServer?.close();
  } catch {}
  try {
    pdfServer.close();
  } catch {}
  fs.writeFileSync(path.join(tmpDir, "print-check.txt"), lines.join("\n") + "\n");
  process.exit(exitCode);
}
