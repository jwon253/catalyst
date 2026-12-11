// Thumbnail sizes for the board, smallest first, as target column widths in px.
// This is the only place the sizes are defined: the chosen width is written to
// the --pin-size CSS variable on <html>, and the choice is kept in localStorage.
export const PIN_SIZE_PX = { xxs: 75, xs: 110, s: 160, m: 215, l: 280, xl: 380 } as const;
export type PinSize = keyof typeof PIN_SIZE_PX;
export const PIN_SIZES = Object.keys(PIN_SIZE_PX) as PinSize[];
export const DEFAULT_PIN_SIZE: PinSize = "l";
export const PIN_SIZE_KEY = "catalyst:pin-size";
/** Window event fired when the size changes, so the board can re-measure. */
export const PIN_SIZE_EVENT = "catalyst:pin-size";

/** Sets data-pin-size and --pin-size on <html> (also done by PIN_SIZE_SCRIPT). */
export function applyPinSize(size: PinSize) {
  const root = document.documentElement;
  root.dataset.pinSize = size;
  root.style.setProperty("--pin-size", `${PIN_SIZE_PX[size]}px`);
}

// Runs in <head> before the page paints so a saved size doesn't flash.
export const PIN_SIZE_SCRIPT = `try{var m=${JSON.stringify(PIN_SIZE_PX)},s=localStorage.getItem(${JSON.stringify(PIN_SIZE_KEY)});if(Object.prototype.hasOwnProperty.call(m,s)){var r=document.documentElement;r.dataset.pinSize=s;r.style.setProperty("--pin-size",m[s]+"px")}}catch(e){}`;
