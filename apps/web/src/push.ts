import { api } from "./api";

/** Ask this browser for notifications and tell the server where to send them. False when that is not possible here: an old browser, no
 * permission, no HTTPS. Nothing is lost then, because the page shows every offer by itself. `ask` may open the browser's question. */
export async function enablePush(key: string, ask: boolean): Promise<boolean> {
  try {
    const sw = navigator.serviceWorker;
    if (!("PushManager" in window) || !(await sw.getRegistration())) return false;
    if ((ask ? await Notification.requestPermission() : Notification.permission) !== "granted") return false;
    const { pushManager } = await sw.ready;
    const options = { userVisibleOnly: true, applicationServerKey: key };
    // A subscription made for another server key is refused: end it and ask again.
    const phone = await pushManager.subscribe(options).catch(async () => {
      await (await pushManager.getSubscription())?.unsubscribe();
      return pushManager.subscribe(options);
    });
    await api("/api/rider/availability", { method: "PUT", json: { push_endpoint: phone.endpoint } });
    return true;
  } catch {
    return false;
  }
}
