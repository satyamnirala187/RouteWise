import { useCallback, useRef, useState } from "react";
import { readCurrentPosition } from "./reroute";

// The proof of a delivery: a photo from the phone's camera, made small before it is stored or sent, with the time and, if the phone
// has one, a position read for this photo only. Drawing it again also drops everything the camera wrote into the file.

/** As the server takes it. */
export interface Photo { image: string; taken_at: string; lat: number | null; lng: number | null; accuracy_m: number | null; }

const MAX_SIDE = 1280;
const QUALITY = 0.6;   // with MAX_SIDE: about 150 KB instead of several MB, and a door number stays readable
const POSITION_MS = 8_000;   // also ends a permission question nobody answers
const ANY = { max_accuracy_m: Infinity, max_age_s: Infinity };   // the office sees how exact it is

async function compress(file: Blob): Promise<string> {
  const picture = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  canvas.getContext("2d")!.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  const [type, image] = canvas.toDataURL("image/jpeg", QUALITY).split(",");
  if (type !== "data:image/jpeg;base64" || !image) throw new Error("no JPEG");
  return image;
}

/** Fails only if the file is not a picture. Without a position the photo still counts. */
export async function takePhoto(file: Blob): Promise<Photo> {
  const taken_at = new Date().toISOString();
  const [image, fix] = await Promise.all([compress(file), readCurrentPosition(ANY, { signal: AbortSignal.timeout(POSITION_MS) }).catch(() => null)]);
  return { image, taken_at, lat: fix?.lat ?? null, lng: fix?.lng ?? null, accuracy_m: fix?.accuracy_m ?? null };
}

/** The order that waits for "Yes, delivered", with its photo. `photo` is null while it is being prepared, and when it `failed`. */
export interface Proof { id: string; photo: Photo | null; failed?: true }

export function useProof() {
  const [proof, setProof] = useState<Proof | null>(null);
  const turn = useRef(0);   // the newest photo wins
  const cancel = useCallback(() => { turn.current += 1; setProof(null); }, []);
  const take = useCallback((id: string, file: Blob) => {
    const mine = (turn.current += 1);
    setProof({ id, photo: null });
    takePhoto(file).then((photo): Proof => ({ id, photo }), (): Proof => ({ id, photo: null, failed: true }))
      .then((p) => { if (mine === turn.current) setProof(p); });
  }, []);
  return { proof, take, cancel };
}
