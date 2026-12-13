"use client";

import { useSyncExternalStore } from "react";
import {
  DEFAULT_PIN_LAYOUT,
  DEFAULT_PIN_SIZE,
  PIN_LAYOUT_KEY,
  PIN_SIZES,
  PIN_SIZE_EVENT as EVENT,
  PIN_SIZE_KEY,
  applyPinSize,
  readPinLayout,
  type PinLayout,
  type PinSize,
} from "@/lib/pin-size";

function read(): PinSize {
  const s = document.documentElement.dataset.pinSize;
  return PIN_SIZES.includes(s as PinSize) ? (s as PinSize) : DEFAULT_PIN_SIZE;
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  return () => window.removeEventListener(EVENT, onChange);
}

function apply(size: PinSize) {
  applyPinSize(size);
  try {
    localStorage.setItem(PIN_SIZE_KEY, size);
  } catch {}
  window.dispatchEvent(new Event(EVENT));
}

/** − / + buttons in the top bar that shrink or grow the artwork thumbnails. */
export function SizeControl() {
  const size = useSyncExternalStore(subscribe, read, () => DEFAULT_PIN_SIZE);
  const i = PIN_SIZES.indexOf(size);
  const btn =
    "flex size-7 items-center justify-center text-muted transition hover:bg-surface hover:text-foreground disabled:pointer-events-none disabled:opacity-30";

  return (
    <div role="group" aria-label="Thumbnail size" className="flex items-center rounded-md border border-line">
      <button
        type="button"
        className={`${btn} rounded-l-md`}
        onClick={() => apply(PIN_SIZES[i - 1])}
        disabled={i <= 0}
        aria-label="Smaller thumbnails (more columns)"
        title="Smaller thumbnails"
      >
        <svg viewBox="0 0 16 16" className="size-3.5" fill="currentColor" aria-hidden>
          {[1, 6, 11].flatMap((x) => [1, 6, 11].map((y) => <rect key={`${x}-${y}`} x={x} y={y} width="4" height="4" />))}
        </svg>
      </button>
      <span className="h-4 w-px bg-line" aria-hidden />
      <button
        type="button"
        className={`${btn} rounded-r-md`}
        onClick={() => apply(PIN_SIZES[i + 1])}
        disabled={i >= PIN_SIZES.length - 1}
        aria-label="Larger thumbnails (fewer columns)"
        title="Larger thumbnails"
      >
        <svg viewBox="0 0 16 16" className="size-3.5" fill="currentColor" aria-hidden>
          {[1, 9].flatMap((x) => [1, 9].map((y) => <rect key={`${x}-${y}`} x={x} y={y} width="6" height="6" />))}
        </svg>
      </button>
    </div>
  );
}

function applyLayout(layout: PinLayout) {
  document.documentElement.dataset.pinLayout = layout;
  try {
    localStorage.setItem(PIN_LAYOUT_KEY, layout);
  } catch {}
  window.dispatchEvent(new Event(EVENT));
}

const LAYOUTS: { value: PinLayout; label: string; bars: [number, number, number, number][] }[] = [
  // Three columns of different heights: same width.
  { value: "columns", label: "Same width (columns)", bars: [[1, 1, 4, 9], [6, 1, 4, 5], [11, 1, 4, 11], [6, 8, 4, 7]] },
  // Two rows of different widths: same height.
  { value: "rows", label: "Same height (rows)", bars: [[1, 2, 8, 5], [11, 2, 4, 5], [1, 9, 4, 5], [7, 9, 8, 5]] },
];

/** Toggle in the top bar between same-width columns and same-height rows. */
export function LayoutControl() {
  const layout = useSyncExternalStore(subscribe, readPinLayout, () => DEFAULT_PIN_LAYOUT);
  return (
    <div role="group" aria-label="Board layout" className="flex items-center rounded-md border border-line">
      {LAYOUTS.map((l, i) => (
        <button
          key={l.value}
          type="button"
          onClick={() => applyLayout(l.value)}
          aria-pressed={layout === l.value}
          aria-label={l.label}
          title={l.label}
          className={`flex size-7 items-center justify-center transition hover:text-foreground ${
            i === 0 ? "rounded-l-md" : "rounded-r-md border-l border-line"
          } ${layout === l.value ? "bg-surface text-foreground" : "text-muted hover:bg-surface"}`}
        >
          <svg viewBox="0 0 16 16" className="size-3.5" fill="currentColor" aria-hidden>
            {l.bars.map(([x, y, w, h]) => (
              <rect key={`${x}-${y}`} x={x} y={y} width={w} height={h} rx="0.5" />
            ))}
          </svg>
        </button>
      ))}
    </div>
  );
}
