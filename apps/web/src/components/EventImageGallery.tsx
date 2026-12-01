import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Expand, X } from "lucide-react";
import type { EventGalleryImage } from "../lib/api";
import SatelliteImage from "./SatelliteImage";
const kindLabel = { publisher: "Publisher photo", satellite: "Satellite", social: "Social photo", retained: "Retained location context" };
export default function EventImageGallery({ images, onOpenEvent }: { images: EventGalleryImage[]; onOpenEvent?: (id: string) => void }) {
  const [index, setIndex] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const touch = useRef<number | null>(null);
  const selected = Math.min(index, Math.max(0, images.length - 1));
  const image = images[selected];
  const move = (offset: number) => setIndex((selected + offset + images.length) % images.length);
  useEffect(() => {
    if (expanded && !dialog.current?.open) dialog.current?.showModal();
    else if (!expanded && dialog.current?.open) dialog.current.close();
  }, [expanded]);
  if (!image) return null;
  const frame = (large: boolean) => <>
    <div className="event-gallery-stage" onTouchStart={(event) => { touch.current = event.changedTouches[0]?.clientX ?? null; }} onTouchEnd={(event) => {
      const x = event.changedTouches[0]?.clientX;
      if (touch.current !== null && x !== undefined && Math.abs(x - touch.current) > 45) move(x < touch.current ? 1 : -1);
      touch.current = null;
    }}>
      <button type="button" className="event-gallery-image" onClick={() => setExpanded(!large)} aria-label={large ? "Close expanded image" : "Enlarge image"}>
        <SatelliteImage key={image.id} sources={[image.preview_url]} alt={image.title} loading="eager" className="event-gallery-photo" />
        {!large && <Expand className="event-gallery-expand" aria-hidden="true" size={18} />}
      </button>
      {images.length > 1 && <>
        <button type="button" className="event-gallery-prev" aria-label="Previous image" onClick={() => move(-1)}><ChevronLeft size={20} /></button>
        <button type="button" className="event-gallery-next" aria-label="Next image" onClick={() => move(1)}><ChevronRight size={20} /></button>
      </>}
      <span className="event-gallery-counter" aria-live="polite">{selected + 1} / {images.length}</span>
    </div>
    <figcaption className="event-gallery-caption">
      <div><strong>{kindLabel[image.kind]}</strong><span>{image.time ? `${image.time_label} ${new Date(image.time).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}` : "Time unverified"}</span></div>
      <p className="event-gallery-title">{image.title}</p>
      <div>{image.source_url && /^https:\/\//.test(image.source_url) ? <a href={image.source_url} target="_blank" rel="noreferrer">{image.source_name} ↗</a> : <span>{image.source_name}</span>}<span>{image.location_label}</span></div>
      <small>{image.notice}</small>
      {image.related_event_id && onOpenEvent && <button type="button" onClick={() => { setExpanded(false); onOpenEvent(image.related_event_id!); }}>Open original event</button>}
    </figcaption>
  </>;
  return <section className="event-gallery" aria-label="Event image gallery" tabIndex={0} onKeyDown={(event) => {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); move(event.key === "ArrowLeft" ? -1 : 1); }
  }}>
    <figure>{frame(false)}</figure>
    {images.length > 1 && <div className="event-gallery-thumbnails" role="group" aria-label="Choose an image">{images.map((item, position) => <button key={item.id} type="button" aria-label={`Image ${position + 1}: ${item.source_name}`} aria-pressed={selected === position} onClick={() => setIndex(position)}>
      <SatelliteImage sources={[item.preview_url]} alt="" compact className="event-gallery-thumbnail" />
    </button>)}</div>}
    <dialog ref={dialog} className="event-gallery-dialog" aria-label="Expanded event image" onClose={() => setExpanded(false)} onClick={(event) => { if (event.target === event.currentTarget) setExpanded(false); }}>
      <button type="button" className="event-gallery-close" onClick={() => setExpanded(false)} aria-label="Close image"><X size={20} /></button>
      {expanded && <figure>{frame(true)}</figure>}
    </dialog>
  </section>;
}
