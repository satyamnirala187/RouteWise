// Nothing on the screen may change by itself under the rider's thumb. What arrives unasked (a refresh, a background sync, a
// connection that returns) waits here until the screen is untouched for a moment and no question is open.

export const QUIET_MS = 5_000;

let last = 0;       // the last touch, scroll or key
let down = false;   // a finger is on the screen
const touched = () => { last = Date.now(); };
const on = (type: string, f: () => void) => document.addEventListener(type, f, { capture: true, passive: true });
on("pointerdown", () => { down = true; touched(); });
for (const type of ["pointerup", "pointercancel"]) on(type, () => { down = false; touched(); });
for (const type of ["scroll", "keydown"]) on(type, touched);
// A page that was in the background was not being touched.
on("visibilitychange", () => { last = 0; if (document.hidden) down = false; });

/** An open dialog, a question or choice marked `data-hold`, or an open list. */
const questionOpen = () => document.querySelector("dialog[open], [data-hold]") !== null || document.activeElement instanceof HTMLSelectElement;
export const interacting = (): boolean => down || Date.now() - last < QUIET_MS || questionOpen();
export async function whenIdle(): Promise<void> { while (interacting()) await new Promise((r) => setTimeout(r, 250)); }
