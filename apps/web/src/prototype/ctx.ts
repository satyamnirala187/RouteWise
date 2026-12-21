import type { ProtoState, TabId } from "./model";
/** What every workspace screen gets: the in-memory state, a way to change it (with an announcement), and navigation. */
export interface Ctx { s: ProtoState; update: (f: (s: ProtoState) => ProtoState, msg?: string) => void; say: (m: string) => void; go: (t: TabId) => void }
