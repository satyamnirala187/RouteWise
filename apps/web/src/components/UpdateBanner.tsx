import { useShellUpdate } from "../offline/shell";

/** A newer build is installed and waiting. It is used the next time the app is opened; nothing changes under the rider's hands.
 * It sits in the page flow after the app and sticks to the bottom of the screen, so at scroll end it rests BELOW the last
 * content instead of covering it, and while it is hidden it takes no space. The bottom padding clears a device safe area. */
export default function UpdateBanner() {
  const apply = useShellUpdate();
  if (!apply) return null;
  return (
    <div role="status" data-testid="shell-update"
      className="sticky bottom-0 z-50 flex flex-wrap items-center gap-3 bg-rw-ink px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-sm text-rw-paper">
      <p className="flex-1">A new version of RouteWise is ready. It will be used the next time you open the app.</p>
      <button type="button" onClick={apply} className="min-h-11 rounded-full border-2 border-rw-paper px-4 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-paper">
        Reload to update
      </button>
    </div>
  );
}
