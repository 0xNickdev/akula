"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { Fin } from "@/components/Fin";

const BARS = 11;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));

/** A dorsal fin in ordered dither, drawn at low resolution and scaled up with hard pixels. */
function drawFin(ctx: CanvasRenderingContext2D, p: number, color: string) {
  const { width: w, height: h } = ctx.canvas;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = color;
  const cx = w * (0.98 - p * 0.72), base = h * 0.92;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const u = (x - cx) / (h * 0.72), v = (base - y) / (h * 0.8);
      if (v < 0 || v > 1) continue;
      const back = -0.95 + v * 0.9 + v * v * 0.5, front = 0.42 - v * 0.05 - Math.pow(v, 3) * 0.12;
      if (u < back || u > front) continue;
      const shade = clamp(0.9 - (u - back) / (front - back) * 0.72 + Math.sin(y * 0.13 + p * 16) * 0.07);
      if (shade * 16 > BAYER[(y % 4) * 4 + (x % 4)]!) ctx.fillRect(x, y, 1, 1);
    }
  }
}

export function ScrollStory() {
  const root = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = root.current, cv = canvas.current;
    if (!el || !cv || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = cv.getContext("2d")!;
    const frames = [...el.querySelectorAll<HTMLElement>("[data-frame]")];
    const bars = [...el.querySelectorAll<HTMLElement>(".story-bar")];
    let raf = 0, last = -1;

    const render = () => {
      raf = 0;
      const span = el.offsetHeight - innerHeight;
      const p = clamp(-el.getBoundingClientRect().top / span);
      if (Math.abs(p - last) < 0.0004) return;
      last = p;
      el.style.setProperty("--p", p.toFixed(4));
      const count = 5, seg = 1 / count;
      frames.forEach((f) => {
        const i = Number(f.dataset.i);
        const local = (p - i * seg) / seg;
        const fadeIn = i === 0 ? 1 : clamp(local / 0.22);
        const fadeOut = i === count - 1 ? 1 : clamp((1 - local) / 0.22);
        const o = Math.min(fadeIn, fadeOut);
        f.style.opacity = String(o);
        f.style.visibility = o < 0.01 ? "hidden" : "visible";
        f.style.transform = `translate3d(0, ${(1 - fadeIn) * 44 - (1 - fadeOut) * 44}px, 0) scale(${1 + (1 - fadeOut) * 0.05})`;
        f.style.setProperty("--local", clamp(local).toFixed(3));
      });
      // The bars slice the first two frames, then retract before the frame with data appears.
      const open = clamp((p - 0.34) / 0.07);
      bars.forEach((b, i) => {
        const home = ((i + 0.5) / BARS) * 100;
        const drift = Math.sin(p * 14 + i * 1.7) * 2.6;
        b.style.transform = `translate3d(calc(${home + drift}vw - 50%), 0, 0) scaleY(${1 - open})`;
      });
      drawFin(ctx, p, getComputedStyle(el).getPropertyValue("--dither").trim() || "#8fb3ff");
    };
    const onScroll = () => { raf ||= requestAnimationFrame(render); };
    addEventListener("scroll", onScroll, { passive: true });
    addEventListener("resize", onScroll);
    render();
    return () => { removeEventListener("scroll", onScroll); removeEventListener("resize", onScroll); cancelAnimationFrame(raf); };
  }, []);

  return (
    <section className="story" ref={root} aria-label="Why Akula exists">
      <div className="story-stage">
        <canvas ref={canvas} className="story-fin" width={320} height={180} aria-hidden />
        <div className="story-bars" aria-hidden>{Array.from({ length: BARS }, (_, i) => <span className="story-bar" key={i} />)}</div>

        <div className="story-frame" data-frame data-i="0">
          <h2 className="story-type">A star is<br />not a result.</h2>
        </div>
        <p className="story-note story-float" data-frame data-i="0">In SWE-Skills-Bench, 39 of 49 skills gave no gain in pass rate.</p>
        <div className="story-frame" data-frame data-i="1">
          <h2 className="story-type">Install nothing<br />on faith.</h2>
        </div>
        <p className="story-note story-float" data-frame data-i="1">Snyk reviewed 3,984 public skills and confirmed 76 with malicious payloads.</p>
        <div className="story-frame story-split" data-frame data-i="2">
          <div>
            <h2 className="story-type story-type-sm">Measure the<br />difference.</h2>
            <p className="story-note">The same tasks, with the skill and without it. Only deterministic checks decide who passed.</p>
          </div>
          <figure className="story-plot">
            {[["Model A", 62, 88], ["Model B", 58, 76], ["Model C", 46, 60]].map(([m, a, b], i) => (
              <div className="story-plot-row" key={m} style={{ "--i": i, "--a": a, "--b": b } as React.CSSProperties}>
                <span>{m}</span><span className="story-track"><i className="story-base" /><i className="story-skill" /></span>
              </div>
            ))}
            <figcaption>Illustration of the method, not measured data.</figcaption>
          </figure>
        </div>
        <div className="story-frame" data-frame data-i="3">
          <h2 className="story-type">One hash.<br />One verdict.</h2>
          <p className="story-note">Change a single file and the old numbers stop applying.</p>
        </div>
        <div className="story-frame story-end" data-frame data-i="4">
          <p className="story-logo"><Fin size={120} /> AKULA</p>
          <div className="story-cta">
            <Link className="button button-primary" href="/submit">Check a skill</Link>
            <Link className="button" href="/methodology">Read the methodology</Link>
          </div>
        </div>
      </div>
    </section>
  );
}
