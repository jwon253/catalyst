// Thumbnail sizes for the board, smallest first. The pixel widths live in
// globals.css (:root[data-pin-size=...]); the choice is kept in localStorage.
export const PIN_SIZES = ["xs", "s", "m", "l", "xl"] as const;
export type PinSize = (typeof PIN_SIZES)[number];
export const DEFAULT_PIN_SIZE: PinSize = "l";
export const PIN_SIZE_KEY = "catalyst:pin-size";
/** Window event fired when the size changes, so the board can re-measure. */
export const PIN_SIZE_EVENT = "catalyst:pin-size";

// Runs in <head> before the page paints so a saved size doesn't flash.
export const PIN_SIZE_SCRIPT = `try{var s=localStorage.getItem(${JSON.stringify(PIN_SIZE_KEY)});if(${JSON.stringify(PIN_SIZES)}.indexOf(s)>-1)document.documentElement.dataset.pinSize=s}catch(e){}`;
