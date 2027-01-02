import type { PhotoInfo } from "../api";
import { pinLink } from "../links";

/** The rider's proof of one delivery: the photo (a tap opens it full size), and when and where it was taken. */
export default function DeliveryPhoto({ orderId, name, photo }: { orderId: string; name: string; photo: PhotoInfo }) {
  const src = `/api/admin/orders/${orderId}/photo`;
  return (
    <span className="mt-1 flex items-center gap-3 text-[15px] text-rw-muted" data-testid="delivery-photo">
      <a href={src} target="_blank" rel="noopener noreferrer"><img src={src} alt={`Photo of the delivery: ${name}`} loading="lazy" className="size-16 min-w-16 rounded-[10px] border border-rw-line object-cover" /></a>
      <span>
        <span className="block font-bold text-rw-ink">{photo.time}</span>
        {photo.lat !== null && photo.lng !== null
          ? <a href={pinLink(photo.lat, photo.lng)} target="_blank" rel="noopener noreferrer" className="inline-block min-h-6 underline underline-offset-4"><span className="whitespace-nowrap">{photo.lat.toFixed(4)}, {photo.lng.toFixed(4)}</span> <span className="whitespace-nowrap">±{Math.round(photo.accuracy_m ?? 0)} m</span></a>
          : "No location"}
      </span>
    </span>
  );
}
