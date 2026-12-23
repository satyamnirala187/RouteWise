import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { interacting, QUIET_MS, whenIdle } from "./idle";

const fire = (type: string) => document.dispatchEvent(new Event(type));
beforeEach(() => { vi.useFakeTimers(); document.body.innerHTML = ""; fire("pointerup"); vi.advanceTimersByTime(QUIET_MS); });
afterEach(() => vi.useRealTimers());

it.each(["scroll", "keydown", "pointerup"])("waits %s plus a quiet moment", (type) => {
  expect(interacting()).toBe(false);
  fire(type);
  vi.advanceTimersByTime(QUIET_MS - 1);
  expect(interacting()).toBe(true);
  vi.advanceTimersByTime(1);
  expect(interacting()).toBe(false);
});

it("waits as long as a finger is down", () => {
  fire("pointerdown");
  vi.advanceTimersByTime(QUIET_MS * 10);
  expect(interacting()).toBe(true);
});

it.each(["<dialog open></dialog>", "<div data-hold></div>"])("waits as long as %s is on the screen", async (html) => {
  document.body.innerHTML = html;
  const done = vi.fn();
  void whenIdle().then(done);
  await vi.advanceTimersByTimeAsync(QUIET_MS * 10);
  expect(done).not.toHaveBeenCalled();
  document.body.innerHTML = "";
  await vi.advanceTimersByTimeAsync(300);
  expect(done).toHaveBeenCalled();
});

it("waits while a list is open", () => {
  document.body.innerHTML = "<select><option>1</option></select>";
  const list = document.querySelector("select")!;
  list.focus();
  expect(interacting()).toBe(true);
  list.blur();
  expect(interacting()).toBe(false);
});

it("does not wait after the page was in the background", () => {
  fire("keydown");
  fire("visibilitychange");
  expect(interacting()).toBe(false);
});
