"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_PIN_SIZE, PIN_SIZES, PIN_SIZE_KEY, type PinSize } from "@/lib/pin-size";

const EVENT = "catalyst:pin-size";

function read(): PinSize {
  const s = document.documentElement.dataset.pinSize;
  return (PIN_SIZES as readonly string[]).includes(s ?? "") ? (s as PinSize) : DEFAULT_PIN_SIZE;
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  return () => window.removeEventListener(EVENT, onChange);
}

function apply(size: PinSize) {
  document.documentElement.dataset.pinSize = size;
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
          {[1, 6, 11].flatMap((x) => [1, 6, 11].map((y) => <rect key={`${x}${y}`} x={x} y={y} width="4" height="4" />))}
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
          {[1, 9].flatMap((x) => [1, 9].map((y) => <rect key={`${x}${y}`} x={x} y={y} width="6" height="6" />))}
        </svg>
      </button>
    </div>
  );
}
