import type { ReactNode } from "react";
import { KIND_LABEL, type ConfirmationState, type DestinationKind } from "../api";
import { Card, cardTitle, quietButton, StatusDot } from "../ui/primitives";

export type Note = { kind: "error" | "ok" | "warn"; text: string; details?: string[] } | null;

/** The result of a request. */
export function Message({ note, onReload, reloadLabel = "Reload the latest version" }: { note: Note; onReload?: () => void; reloadLabel?: string }) {
  if (!note) return null;
  return (
    <div role={note.kind === "error" ? "alert" : "status"}>
      <StatusDot tone={note.kind === "error" ? "red" : note.kind === "warn" ? "amber" : "green"}>{note.text}</StatusDot>
      {note.details && note.details.length > 0 && <ul className="mt-1 list-disc pl-5 text-rw-muted">{note.details.map((d) => <li key={d}>{d}</li>)}</ul>}
      {onReload && <button type="button" onClick={onReload} className={`${quietButton} underline`}>{reloadLabel}</button>}
    </div>
  );
}

export const CONFIRMATION_LABEL: Record<ConfirmationState, string> = {
  confirmed: "Confirmed",
  not_confirmed: "Not confirmed",
  outdated: "Outdated — must confirm again",
};

export function ConfirmationStatus({ state }: { state: ConfirmationState }) {
  return <span data-testid="confirmation"><StatusDot tone={state === "confirmed" ? "green" : "amber"}>{CONFIRMATION_LABEL[state]}</StatusDot></span>;
}

/** Admin-side destination label: Home and Custom are named, never located. */
export function destinationLabel(kind: DestinationKind | null | undefined): string {
  if (!kind) return "Not chosen yet";
  if (kind === "home") return "Home (private)";
  if (kind === "custom") return "Custom (private)";
  if (kind === "last_stop") return "Last stop (route ends at the final delivery)";
  return KIND_LABEL[kind];
}

export function Section({ title, children, testId }: { title: string; children: ReactNode; testId?: string }) {
  return (
    <Card label={title} className="p-5"><div data-testid={testId}>
      <h2 className={`mb-3 ${cardTitle}`}>{title}</h2>
      {children}
    </div></Card>
  );
}

export function mapsUrl(lat: number, lng: number) {
  return `https://www.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

export function parseCoords(text: string): [number, number] | null {
  const m = text.trim().match(/^(-?\d{1,3}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = Number(m[1]), lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lat, lng] : null;
}

export const COORD_HELP = "Latitude, longitude in decimal degrees, inside DU North Campus — for example 28.6951, 77.2147. Copy them from a dropped pin in Google Maps.";
