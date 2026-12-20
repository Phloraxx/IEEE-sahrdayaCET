import { useState, type ComponentPropsWithoutRef, type ReactNode } from "react";

type PortraitProps = ComponentPropsWithoutRef<"img"> & { fallback: ReactNode };

export function Portrait({ src, srcSet, fallback, alt, ...props }: PortraitProps) {
  const [stage, setStage] = useState(srcSet ? "variant" : "original");
  if (!src || stage === "failed") return fallback;

  // A busy resize service can reject a thumbnail even when the upload exists.
  // Remount without srcSet once, then fall back to initials if both fail.
  const fail = () => setStage(stage === "variant" ? "original" : "failed");
  return (
    <img
      {...props}
      key={stage}
      src={src}
      srcSet={stage === "variant" ? srcSet : undefined}
      alt={alt}
      onError={fail}
      ref={(image) => {
        // An SSR image may have failed before React attached onError.
        if (image?.complete && !image.naturalWidth) fail();
      }}
    />
  );
}
