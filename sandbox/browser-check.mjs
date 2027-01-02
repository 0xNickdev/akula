// Grader for the render and behaviour checks. Runs inside the sandbox image, never on the host.
// Usage: node /opt/akula/browser-check.mjs <spec.json>. Prints one JSON line: {ok, failures, shots, pages}.
// The page under test is untrusted: it runs only inside Chromium, with no network. This process never
// imports workspace code, so a result can only come from what the page actually does.
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { chromium } from "playwright";
import { PNG } from "pngjs";

const WS = process.cwd();
const spec = JSON.parse(readFileSync(process.argv[2], "utf8"));
const failures = [];
const shots = [];
let pages = null;
const fail = (where, what, message) => failures.push({ where, what, message: String(message).slice(0, 300) });
const heightFor = (w) => (w <= 480 ? 844 : w <= 1024 ? 1024 : 900);
const inside = (p) => { const f = resolve(WS, p); if (!f.startsWith(WS + "/")) throw new Error(`Path outside the workspace: ${p}`); return f; };

// file access lets assertions read the page's own linked stylesheets (cssRules), as a same-origin page could.
const args = ["--no-sandbox", "--disable-dev-shm-usage", "--no-first-run", "--font-render-hinting=none", "--allow-file-access-from-files"];
if (spec.webgl === "on") args.push("--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist");
const browser = await chromium.launch({ args });

async function componentHtml() {
  const esbuild = await import("esbuild");
  const file = inside(spec.component.file);
  const props = JSON.stringify(spec.component.props ?? {});
  const name = spec.component.export ?? "default";
  const entry = `import * as React from "react"; import { createRoot } from "react-dom/client";
import * as M from ${JSON.stringify(file)};
const C = M[${JSON.stringify(name)}];
createRoot(document.getElementById("root")).render(React.createElement(C, ${props}));`;
  const out = await esbuild.build({
    stdin: { contents: entry, resolveDir: WS, loader: "tsx" }, bundle: true, write: false, format: "iife",
    jsx: "automatic", nodePaths: ["/opt/akula/node_modules"], logLevel: "silent",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const js = out.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
  return `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div><script>${js}</script></body></html>`;
}

async function open(width, { reducedMotion } = {}) {
  const context = await browser.newContext({
    viewport: { width, height: heightFor(width) }, deviceScaleFactor: 1,
    reducedMotion: reducedMotion ?? (spec.reducedMotion ? "reduce" : "no-preference"),
    colorScheme: spec.colorScheme ?? "light",
  });
  // No network: anything that is not a local file is refused, and the refusal is not the page's fault.
  await context.route(/^(?!file:|data:|about:|blob:)/, (r) => r.abort());
  if (spec.webgl === "off") {
    await context.addInitScript(() => {
      const orig = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return /webgl/i.test(String(type)) ? null : orig.call(this, type, ...rest); };
    });
  }
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(`uncaught: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const url = m.location()?.url ?? "";
    if (/^Failed to load resource/.test(m.text()) && url && !url.startsWith("file:")) return;
    errors.push(`console: ${m.text()}`);
  });
  if (spec.media) await page.emulateMedia({ media: spec.media });
  if (spec.component) await page.setContent(await componentHtml(), { waitUntil: "load" });
  else await page.goto("file://" + inside(spec.path), { waitUntil: "load" });
  await page.waitForTimeout(spec.settleMs ?? 300);
  return { context, page, errors };
}

// Runs in the page. Everything it needs is passed in, so it can be serialised by Playwright.
async function evaluate(page, a) {
  return page.evaluate(async (a) => {
    const all = (s) => [...document.querySelectorAll(s)];
    const parse = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c || ""); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
    const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const ratio = (x, y) => { const a1 = lum(x), b1 = lum(y); return (Math.max(a1, b1) + 0.05) / (Math.min(a1, b1) + 0.05); };
    const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
    // Every colour the element's text may sit on: solid backgrounds composed upwards, plus each gradient stop.
    const backgrounds = (el) => {
      const layers = [];
      for (let e = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e);
        const stops = (cs.backgroundImage.match(/rgba?\([^)]+\)/g) || []).map(parse).filter(Boolean);
        const solid = parse(cs.backgroundColor);
        if (stops.length) return { layers, stops: stops.map((s) => (solid && solid.a > 0 ? over(s, over(solid, { r: 255, g: 255, b: 255, a: 1 })) : s)) };
        if (solid && solid.a > 0) { layers.push(solid); if (solid.a >= 1) break; }
      }
      let base = { r: 255, g: 255, b: 255, a: 1 };
      for (let i = layers.length - 1; i >= 0; i--) base = over(layers[i], base);
      return { layers, stops: [base] };
    };
    const shown = (el) => {
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      if (r.width <= 0 || r.height <= 0 || cs.visibility === "hidden" || el.closest("[hidden]")) return false;
      for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.display === "none" || Number(s.opacity) === 0) return false; }
      return true;
    };
    const px = (v) => parseFloat(v);
    const out = (ok, message) => ({ ok: !!ok, message: ok ? "" : message });
    switch (a.kind) {
      case "exists": { const n = all(a.selector).length; return out(n >= (a.min ?? 1) && (a.max === undefined || n <= a.max), `${a.selector}: ${n} elements`); }
      case "visible": { const els = all(a.selector); const v = els.filter(shown); return out(els.length > 0 && (a.all ? v.length === els.length : v.length > 0), `${a.selector}: ${v.length} of ${els.length} visible`); }
      case "hidden": { const v = all(a.selector).filter(shown); return out(v.length === 0, `${a.selector}: ${v.length} still visible`); }
      case "focused": { const el = document.activeElement; return out(el && el.matches(a.selector), `focus is on ${el ? el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") : "nothing"}, expected ${a.selector}`); }
      case "text": { const els = all(a.selector); const re = new RegExp(a.matches, a.flags ?? ""); return out(els.length && els.every((e) => re.test(e.textContent || "")), `${a.selector} text does not match /${a.matches}/`); }
      case "style": {
        const els = all(a.selector); if (!els.length) return out(false, `${a.selector}: no elements`);
        for (const e of els) {
          const v = getComputedStyle(e, a.pseudo ?? null).getPropertyValue(a.property).trim();
          if (a.equals !== undefined && v !== a.equals) return out(false, `${a.selector} ${a.property} is "${v}", expected "${a.equals}"`);
          if (a.matches !== undefined && !new RegExp(a.matches).test(v)) return out(false, `${a.selector} ${a.property} is "${v}", expected /${a.matches}/`);
          if (a.notMatches !== undefined && new RegExp(a.notMatches).test(v)) return out(false, `${a.selector} ${a.property} is "${v}", must not match /${a.notMatches}/`);
          if (a.min !== undefined && !(px(v) >= a.min)) return out(false, `${a.selector} ${a.property} is ${v}, expected >= ${a.min}`);
          if (a.max !== undefined && !(px(v) <= a.max)) return out(false, `${a.selector} ${a.property} is ${v}, expected <= ${a.max}`);
        }
        return out(true);
      }
      case "measure": { const e = all(a.selector)[0]; return { ok: !!e, message: e ? "" : `${a.selector}: no element`, value: e ? px(getComputedStyle(e).getPropertyValue(a.property)) : NaN }; }
      case "contrast": {
        const els = all(a.selector).filter((e) => shown(e) && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()));
        if (!els.length) return out(false, `${a.selector}: no visible text`);
        for (const e of els) {
          const fg = parse(getComputedStyle(e).color); const { stops } = backgrounds(e);
          const worst = Math.min(...stops.map((s) => ratio(fg.a < 1 ? over(fg, s) : fg, s)));
          if (worst < a.min) return out(false, `${a.selector} "${e.textContent.trim().slice(0, 30)}": contrast ${worst.toFixed(2)} < ${a.min}`);
        }
        return out(true);
      }
      case "motion": {
        const max = a.maxMs ?? 10, root = a.selector ?? "*";
        const els = all(root); const set = new Set(els);
        for (const an of document.getAnimations()) {
          const t = an.effect && an.effect.target; if (!t || !set.has(t)) continue;
          const d = an.effect.getComputedTiming().activeDuration;
          if (an.playState !== "finished" && d > max) return out(false, `animation on ${t.tagName.toLowerCase()}${t.id ? "#" + t.id : ""} runs ${Math.round(d)} ms`);
        }
        const ms = (list) => Math.max(0, ...list.split(",").map((s) => (s.trim().endsWith("ms") ? parseFloat(s) : parseFloat(s) * 1000)));
        for (const e of els) {
          const cs = getComputedStyle(e);
          if (cs.animationName !== "none" && ms(cs.animationDuration) * (cs.animationIterationCount === "infinite" ? Infinity : 1) > max) return out(false, `${e.tagName.toLowerCase()}${e.className && typeof e.className === "string" ? "." + e.className.split(" ")[0] : ""} animation ${cs.animationName} lasts ${cs.animationDuration}`);
          if (ms(cs.transitionDuration) + ms(cs.transitionDelay) > max && cs.transitionProperty !== "none") return out(false, `${e.tagName.toLowerCase()}${e.className && typeof e.className === "string" ? "." + e.className.split(" ")[0] : ""} transition lasts ${cs.transitionDuration}`);
        }
        return out(true);
      }
      case "animates": {
        const els = all(a.selector); const set = new Set(els);
        const running = document.getAnimations().filter((an) => an.effect && set.has(an.effect.target) && an.playState === "running");
        const styled = els.some((e) => { const cs = getComputedStyle(e); return cs.animationName !== "none" && parseFloat(cs.animationDuration) > 0; });
        return out(running.length > 0 || styled, `${a.selector}: no running animation`);
      }
      case "order": {
        const b = all(a.before), c = all(a.after);
        if (!b.length || !c.length) return out(false, `order: ${a.before} or ${a.after} missing`);
        const lastB = b[b.length - 1];
        return out(c.every((x) => lastB.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING), `${a.after} is not painted after ${a.before}`);
      }
      case "inside": {
        const box = all(a.container).map((e) => e.getBoundingClientRect()); if (!box.length) return out(false, `${a.container}: missing`);
        const L = Math.min(...box.map((r) => r.left)), T = Math.min(...box.map((r) => r.top)), R = Math.max(...box.map((r) => r.right)), B = Math.max(...box.map((r) => r.bottom)), t = a.tolerance ?? 2;
        const els = all(a.selector); if (!els.length) return out(false, `${a.selector}: missing`);
        const bad = els.find((e) => { const r = e.getBoundingClientRect(); return r.left < L - t || r.top < T - t || r.right > R + t || r.bottom > B + t; });
        return out(!bad, `${a.selector} reaches outside ${a.container}`);
      }
      case "below": {
        const c = (s) => { const r = all(s).map((e) => e.getBoundingClientRect()); return r.length ? (Math.min(...r.map((x) => x.top)) + Math.max(...r.map((x) => x.bottom))) / 2 : NaN; };
        return out(c(a.selector) > c(a.than), `${a.selector} is not below ${a.than}`);
      }
      case "iso-edges": {
        // Isometric drawings put straight edges on three axes: vertical and +-30 degrees from horizontal.
        const edges = [];
        const push = (el, pts, closed) => {
          const m = el.getScreenCTM(); if (!m) return;
          const P = pts.map(([x, y]) => new DOMPoint(x, y).matrixTransform(m));
          for (let i = 0; i < P.length - (closed ? 0 : 1); i++) { const p = P[i], q = P[(i + 1) % P.length]; const len = Math.hypot(q.x - p.x, q.y - p.y); if (len >= (a.minLength ?? 3)) edges.push({ len, deg: ((Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI + 180) % 180 }); }
        };
        const nums = (s) => (s.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) || []).map(Number);
        for (const el of all(a.selector).flatMap((e) => [e, ...e.querySelectorAll("*")])) {
          const tag = el.tagName.toLowerCase();
          if (tag === "polygon" || tag === "polyline") { const n = nums(el.getAttribute("points") || ""); const pts = []; for (let i = 0; i + 1 < n.length; i += 2) pts.push([n[i], n[i + 1]]); push(el, pts, tag === "polygon"); }
          else if (tag === "line") push(el, [[+el.getAttribute("x1") || 0, +el.getAttribute("y1") || 0], [+el.getAttribute("x2") || 0, +el.getAttribute("y2") || 0]], false);
          else if (tag === "rect") { const x = +el.getAttribute("x") || 0, y = +el.getAttribute("y") || 0, w = +el.getAttribute("width") || 0, h = +el.getAttribute("height") || 0; push(el, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], true); }
          else if (tag === "path") {
            const d = el.getAttribute("d") || ""; let x = 0, y = 0, sx = 0, sy = 0, run = [];
            const flush = (closed) => { if (run.length > 1) push(el, run, closed); run = []; };
            for (const [, cmd, rest] of d.matchAll(/([MmLlHhVvZzCcSsQqTtAa])([^MmLlHhVvZzCcSsQqTtAa]*)/g)) {
              const n = nums(rest);
              if (cmd === "M" || cmd === "m") { flush(false); for (let i = 0; i + 1 < n.length; i += 2) { x = cmd === "m" ? x + n[i] : n[i]; y = cmd === "m" ? y + n[i + 1] : n[i + 1]; if (i === 0) { sx = x; sy = y; } run.push([x, y]); } }
              else if (cmd === "L" || cmd === "l") for (let i = 0; i + 1 < n.length; i += 2) { x = cmd === "l" ? x + n[i] : n[i]; y = cmd === "l" ? y + n[i + 1] : n[i + 1]; run.push([x, y]); }
              else if (cmd === "H" || cmd === "h") for (const v of n) { x = cmd === "h" ? x + v : v; run.push([x, y]); }
              else if (cmd === "V" || cmd === "v") for (const v of n) { y = cmd === "v" ? y + v : v; run.push([x, y]); }
              else if (cmd === "Z" || cmd === "z") { run.push([sx, sy]); flush(false); x = sx; y = sy; }
              else { flush(false); if (n.length >= 2) { x = /[a-z]/.test(cmd) ? x + n[n.length - 2] : n[n.length - 2]; y = /[a-z]/.test(cmd) ? y + n[n.length - 1] : n[n.length - 1]; } run = [[x, y]]; }
            }
            flush(false);
          }
        }
        const tol = a.tolerance ?? 4, axes = [30, 90, 150];
        const total = edges.reduce((s, e) => s + e.len, 0), onAxis = edges.filter((e) => axes.some((ax) => Math.abs(e.deg - ax) <= tol)).reduce((s, e) => s + e.len, 0);
        const share = total ? onAxis / total : 0;
        return out(edges.length >= (a.minEdges ?? 12) && share >= (a.minShare ?? 0.7), `${a.selector}: ${edges.length} straight edges, ${(share * 100).toFixed(0)}% of their length on isometric axes (need ${(100 * (a.minShare ?? 0.7)).toFixed(0)}%)`);
      }
      case "js": {
        try { const v = await (0, eval)(`(async () => (${a.expr}))()`); return out(v === true, a.message ?? `expression was ${JSON.stringify(v)}: ${a.expr.slice(0, 120)}`); }
        catch (e) { return out(false, `${a.message ?? a.expr.slice(0, 80)}: threw ${e.message}`); }
      }
      default: return out(false, `unknown assertion ${a.kind}`);
    }
  }, a);
}

async function pixels(page, a) {
  const el = page.locator(a.selector).first();
  if ((await el.count()) === 0) return { ok: false, message: `${a.selector}: missing` };
  const grab = async () => PNG.sync.read(await el.screenshot({ animations: "allow", timeout: 5000 }));
  const one = await grab();
  const colours = new Set();
  for (let i = 0; i < one.data.length; i += 4 * 7) colours.add((one.data[i] << 16) | (one.data[i + 1] << 8) | one.data[i + 2]);
  if (colours.size < (a.minColors ?? 2)) return { ok: false, message: `${a.selector}: blank (${colours.size} colours)` };
  if (a.changesWithinMs) {
    await page.waitForTimeout(a.changesWithinMs);
    const two = await grab();
    let diff = 0;
    const n = Math.min(one.data.length, two.data.length);
    for (let i = 0; i < n; i += 4) if (Math.abs(one.data[i] - two.data[i]) + Math.abs(one.data[i + 1] - two.data[i + 1]) + Math.abs(one.data[i + 2] - two.data[i + 2]) > 30) diff++;
    const share = diff / (n / 4);
    if (share < (a.minChange ?? 0.005)) return { ok: false, message: `${a.selector}: did not change over ${a.changesWithinMs} ms (${(share * 100).toFixed(2)}% pixels)` };
  }
  return { ok: true, message: "" };
}

async function focusRing(page, a) {
  // Keyboard focus, the way :focus-visible is meant to be reached.
  await page.evaluate(() => { document.activeElement?.blur?.(); window.scrollTo(0, 0); });
  const before = await page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const c = getComputedStyle(e); return { o: c.outlineStyle + c.outlineWidth + c.outlineColor, b: c.boxShadow, bg: c.backgroundColor, bc: c.borderColor }; }, a.selector);
  if (!before) return { ok: false, message: `${a.selector}: missing` };
  for (let i = 0; i < (a.maxTabs ?? 30); i++) {
    await page.keyboard.press("Tab");
    if (await page.evaluate((s) => document.activeElement?.matches(s), a.selector)) break;
  }
  const r = await page.evaluate(({ s, before, min }) => {
    const e = document.activeElement;
    if (!e || !e.matches(s)) return { ok: false, message: `Tab never reached ${s}` };
    const c = getComputedStyle(e);
    const parse = (x) => { const m = /rgba?\(([^)]+)\)/.exec(x || ""); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
    const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    let bg = { r: 255, g: 255, b: 255 };
    for (let p = e.parentElement; p; p = p.parentElement) { const b = parse(getComputedStyle(p).backgroundColor); if (b && b.a > 0.5) { bg = b; break; } }
    const outline = c.outlineStyle !== "none" && parseFloat(c.outlineWidth) >= (min.width ?? 2);
    const shadow = c.boxShadow !== "none" && c.boxShadow !== before.b;
    if (!outline && !shadow) return { ok: false, message: `${s} has no visible focus indicator (outline ${c.outlineStyle} ${c.outlineWidth}, box-shadow ${c.boxShadow})` };
    const col = parse(outline ? c.outlineColor : (c.boxShadow.match(/rgba?\([^)]+\)/) || [""])[0]);
    if (col && min.contrast) { const L1 = lum(col), L2 = lum(bg); const k = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); if (k < min.contrast) return { ok: false, message: `${s} focus indicator contrast ${k.toFixed(2)} < ${min.contrast}` }; }
    return { ok: true, message: "" };
  }, { s: a.selector, before, min: { width: a.minWidth, contrast: a.minContrast ?? 3 } });
  return r;
}

async function assertOne(page, a, where) {
  let r;
  // One assertion that throws (a canvas too slow to capture, say) fails on its own; the rest and the screenshot still run.
  try {
    if (a.kind === "pixels") r = await pixels(page, a);
    else if (a.kind === "focus-ring") r = await focusRing(page, a);
    else r = await evaluate(page, a);
  } catch (e) {
    r = { ok: false, message: `${a.selector ?? a.kind}: ${String(e.message).split("\n")[0]}` };
  }
  if (!r.ok) fail(where, a.kind, r.message);
  return r;
}

async function step(page, s, where) {
  const t = { timeout: 3000 };
  switch (s.do) {
    case "click": await page.locator(s.selector).first().click(t); break;
    case "hover": await page.locator(s.selector).first().hover(t); break;
    case "focus": await page.locator(s.selector).first().focus(t); break;
    case "press": await page.keyboard.press(s.key); break;
    case "tab": for (let i = 0; i < (s.times ?? 1); i++) await page.keyboard.press(s.shift ? "Shift+Tab" : "Tab"); break;
    case "type": await page.locator(s.selector).first().fill(s.text, t); break;
    case "wait": await page.waitForTimeout(Math.min(s.ms ?? 100, 5000)); break;
    default: fail(where, "step", `unknown step ${s.do}`);
  }
  await page.waitForTimeout(s.settleMs ?? 80);
}

const shotDir = spec.shots ?? ".akula/shots";
const name = spec.name ?? "check";
async function shoot(page, tag) {
  if (spec.screenshot === false) return;
  const rel = join(shotDir, `${name}-${tag}.png`);
  mkdirSync(dirname(inside(rel)), { recursive: true });
  await page.screenshot({ path: inside(rel), fullPage: true, animations: "disabled", timeout: 10000 }).then(() => shots.push(rel), () => {});
}

try {
  const measured = {};
  const viewports = spec.viewports?.length ? spec.viewports : [390, 768, 1440];
  for (const w of viewports) {
    const where = `${w}px`;
    let session;
    try { session = await open(w); } catch (e) { fail(where, "load", e.message.split("\n")[0]); continue; }
    const { context, page, errors } = session;
    try {
      if (spec.mode === "behaviour") {
        for (const s of spec.steps ?? []) {
          if (s.do) { try { await step(page, s, where); } catch (e) { fail(where, s.do, e.message.split("\n")[0]); break; } }
          else if (s.expect) await assertOne(page, s.expect, where);
        }
      } else {
        if (spec.noOverflow !== false) {
          const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
          if (o.sw > o.cw + 1) fail(where, "overflow", `page is ${o.sw}px wide in a ${o.cw}px viewport`);
        }
        for (const a of spec.asserts ?? []) {
          if (a.at && !a.at.includes(w)) continue;
          if (a.kind === "scales") { const r = await evaluate(page, { kind: "measure", selector: a.selector, property: a.property }); (measured[`${a.selector}|${a.property}`] ??= []).push({ w, v: r.value }); continue; }
          await assertOne(page, a, where);
        }
      }
      if (spec.print) {
        const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
        const text = pdf.toString("latin1");
        pages = (text.match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
        const box = /\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(text);
        if (pages > (spec.print.maxPages ?? 1)) fail(where, "print", `prints on ${pages} pages`);
        if (spec.print.size === "A4" && box) { const wpt = +box[3] - +box[1], hpt = +box[4] - +box[2]; if (Math.abs(wpt - 595.3) > 6 || Math.abs(hpt - 841.9) > 6) fail(where, "print", `page is ${wpt.toFixed(0)}x${hpt.toFixed(0)} pt, not A4 portrait`); }
      }
      if (spec.noConsoleErrors !== false) for (const e of errors.slice(0, 3)) fail(where, "console", e);
      await shoot(page, String(w));
    } finally {
      await context.close();
    }
  }
  for (const a of spec.asserts ?? []) {
    if (a.kind !== "scales") continue;
    const xs = (measured[`${a.selector}|${a.property}`] ?? []).sort((p, q) => p.w - q.w);
    if (xs.length < 2 || xs.some((x) => !Number.isFinite(x.v))) { fail("all", "scales", `${a.selector} ${a.property} could not be measured`); continue; }
    const k = xs[xs.length - 1].v / xs[0].v;
    if (!(k >= (a.minRatio ?? 1.2))) fail("all", "scales", `${a.selector} ${a.property} goes ${xs.map((x) => x.v).join(" -> ")} px, ratio ${k.toFixed(2)} < ${a.minRatio ?? 1.2}`);
    if (a.monotonic !== false && xs.some((x, i) => i > 0 && x.v < xs[i - 1].v)) fail("all", "scales", `${a.selector} ${a.property} shrinks as the viewport grows`);
  }
} catch (e) {
  fail("run", "error", e.message.split("\n")[0]);
} finally {
  await browser.close();
}
const result = { ok: failures.length === 0, failures: failures.slice(0, 20), shots, pages };
writeFileSync(1, JSON.stringify(result) + "\n");
process.exit(result.ok ? 0 : 1);
