"use client";

import { useLayoutEffect, useRef, useState } from "react";

/*
 * Counting up is a once-per-visit flourish. Numbers that mount in the first
 * moment after the app opens animate together; on later navigations (the
 * owner flips between tabs all day) they appear instantly.
 */
let firstMountAt: number | null = null;
const WINDOW_MS = 600;

function shouldAnimate() {
  const now = performance.now();
  if (firstMountAt === null) firstMountAt = now;
  return now - firstMountAt < WINDOW_MS;
}

/** Animates a number from 0 to `value` on the first screen of a visit. Respects reduced motion. */
export function CountUp({ value, prefix = "", duration = 700 }: { value: number; prefix?: string; duration?: number }) {
  const [n, setN] = useState(value);
  const started = useRef(false);

  // Layout effect: reset to 0 before first paint so the server-rendered value doesn't flash.
  useLayoutEffect(() => {
    if (started.current) {
      setN(value);
      return;
    }
    started.current = true;
    if (!shouldAnimate() || window.matchMedia("(prefers-reduced-motion: reduce)").matches || value === 0) return;
    let raf = 0;
    // Start from the first frame's own timestamp: rAF times can be earlier than
    // performance.now() here, which made progress negative (₹-44 on screen).
    let t0: number | null = null;
    const tick = (t: number) => {
      t0 ??= t;
      const p = Math.max(0, Math.min(1, (t - t0) / duration));
      setN(Math.round(value * (1 - Math.pow(1 - p, 4))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    setN(0);
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);

  return (
    <>
      {prefix}
      {n.toLocaleString("en-IN")}
    </>
  );
}
