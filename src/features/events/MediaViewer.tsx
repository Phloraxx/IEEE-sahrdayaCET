import { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogClose,
} from "@/components/ui/dialog";
import "./viewer.css";
export type Media = (
  | { title: string; year: number; photos: string[] }
  | { playlist: { file: string; title: string; poster: string }[] }
) & { start: number };
export default function MediaViewer({
  media,
  trigger,
  close,
}: {
  media: Media;
  trigger: HTMLButtonElement;
  close: () => void;
}) {
  const [index, setIndex] = useState(media.start);
  const [open, setOpen] = useState(true);
  const [portrait, setPortrait] = useState(true);
  const video = useRef<HTMLVideoElement>(null);
  const swipe = useRef<number | null>(null);
  const album = "photos" in media ? media : null;
  const film = "playlist" in media ? media.playlist[index] : null;
  const count =
    "playlist" in media ? media.playlist.length : media.photos.length;
  const kind = album ? "photo" : "film";
  function step(by: number) {
    setIndex((i) => (i + by + count) % count);
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) video.current?.pause();
        setOpen(v);
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="ev-viewer"
        data-orientation={
          film ? (portrait ? "portrait" : "landscape") : "photo"
        }
        aria-describedby={undefined}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          trigger.focus({ preventScroll: true });
          close();
        }}
        onKeyDown={(e) => {
          if (e.target === video.current) return;
          if (e.key === "ArrowRight") step(1);
          if (e.key === "ArrowLeft") step(-1);
        }}
      >
        <header>
          <DialogTitle aria-live="polite">
            {film?.title || `${album?.title} · ${album?.year}`}
          </DialogTitle>
          <DialogClose aria-label="Close viewer">
            <X size={20} />
          </DialogClose>
        </header>
        <div className="ev-stage">
          {album && (
            <img
              key={index}
              src={`/media/${album.photos[index]}.webp`}
              alt={`${album.title} photograph ${index + 1}`}
              onTouchStart={(e) => {
                swipe.current = e.touches[0]?.clientX ?? null;
              }}
              onTouchEnd={(e) => {
                const delta =
                  (e.changedTouches[0]?.clientX ?? 0) - (swipe.current ?? 0);
                if (swipe.current !== null && Math.abs(delta) > 50)
                  step(delta < 0 ? 1 : -1);
                swipe.current = null;
              }}
            />
          )}
          {film && (
            <video
              key={film.file}
              ref={video}
              onLoadedMetadata={(e) =>
                setPortrait(
                  e.currentTarget.videoHeight > e.currentTarget.videoWidth,
                )
              }
              muted
              autoPlay
              playsInline
              controls
              poster={`/media/${film.poster}.webp`}
              src={`/media/${film.file}.mp4`}
            />
          )}
        </div>
        <footer>
          <Button
            variant="ghost"
            aria-label={`Previous ${kind}`}
            onClick={() => step(-1)}
          >
            <ArrowLeft /> <span>Previous</span>
          </Button>
          <small aria-live="polite">
            {kind} {String(index + 1).padStart(2, "0")} /{" "}
            {String(count).padStart(2, "0")}
          </small>
          <Button
            variant="ghost"
            aria-label={`Next ${kind}`}
            onClick={() => step(1)}
          >
            <span>Next</span>
            <ArrowRight />
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
