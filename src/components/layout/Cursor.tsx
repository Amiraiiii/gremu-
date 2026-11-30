"use client";

import { useEffect, useRef } from "react";

const INTERACTIVE = "a, button, [role='button'], label, select, summary, input[type='checkbox'], input[type='radio'], input[type='submit']";
const TEXT = "input:not([type='checkbox']):not([type='radio']):not([type='submit']):not([type='button']), textarea, [contenteditable='true']";

/**
 * Animated cursor: a dot that follows the pointer exactly and a ring that trails with easing.
 * Over links/buttons the ring grows, on press it squeezes, over text fields it steps aside
 * (native I-beam). Only for a real mouse (pointer: fine + hover) with motion allowed; the native
 * cursor stays until the first mouse move, so nothing depends on this script running.
 */
export function Cursor() {
  const dot = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const fine = matchMedia("(pointer: fine) and (hover: hover)");
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    if (!fine.matches || calm.matches || !dot.current || !ring.current) return;

    const root = document.documentElement;
    const d = dot.current;
    const r = ring.current;
    const target = { x: -100, y: -100 };
    const pos = { x: -100, y: -100 };
    let raf = 0;
    let shown = false;

    const tick = () => {
      // Frame-rate independent easing for the trailing ring.
      pos.x += (target.x - pos.x) * 0.2;
      pos.y += (target.y - pos.y) * 0.2;
      r.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;
      raf = Math.abs(target.x - pos.x) + Math.abs(target.y - pos.y) > 0.1 ? requestAnimationFrame(tick) : 0;
    };

    const setState = (state: "default" | "hover" | "text") => {
      d.dataset.state = state;
      r.dataset.state = state;
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      target.x = e.clientX;
      target.y = e.clientY;
      d.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
      if (!shown) {
        shown = true;
        pos.x = e.clientX;
        pos.y = e.clientY;
        root.classList.add("has-cursor");
      }
      if (!raf) raf = requestAnimationFrame(tick);
    };
    const onOver = (e: PointerEvent) => {
      const el = e.target as Element | null;
      if (!el?.closest) return;
      setState(el.closest(TEXT) ? "text" : el.closest(INTERACTIVE) ? "hover" : "default");
    };
    const onDown = () => (r.dataset.down = "true");
    const onUp = () => (r.dataset.down = "false");
    const onLeave = (e: MouseEvent) => {
      if (!e.relatedTarget) {
        root.classList.remove("has-cursor");
        shown = false;
      }
    };
    const onTouch = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") {
        root.classList.remove("has-cursor");
        shown = false;
      }
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerover", onOver, { passive: true });
    window.addEventListener("pointerdown", onDown, { passive: true });
    window.addEventListener("pointerup", onUp, { passive: true });
    window.addEventListener("pointerdown", onTouch, { passive: true });
    document.addEventListener("mouseout", onLeave);
    return () => {
      cancelAnimationFrame(raf);
      root.classList.remove("has-cursor");
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerover", onOver);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointerdown", onTouch);
      document.removeEventListener("mouseout", onLeave);
    };
  }, []);

  return (
    <>
      <div ref={ring} className="cursor-ring" aria-hidden="true" />
      <div ref={dot} className="cursor-dot" aria-hidden="true" />
    </>
  );
}
