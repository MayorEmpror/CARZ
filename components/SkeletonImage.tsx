"use client";

import { useEffect, useRef, useState } from "react";
import { CarFront } from "lucide-react";
import { cn } from "@/lib/utils";

interface SkeletonImageProps {
  src: string | null | undefined;
  alt: string;
  className?: string;
  containerClassName?: string;
  skeletonClassName?: string;
}

/**
 * Image wrapper that displays an animated skeleton placeholder until the
 * image loads, handles browser-cached images immediately, and degrades cleanly
 * if the image URL is missing or fails to load.
 */
export function SkeletonImage({
  src,
  alt,
  className,
  containerClassName,
  skeletonClassName,
}: SkeletonImageProps) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    if (!src) {
      setLoaded(false);
      return;
    }
    const el = imgRef.current;
    if (el && el.complete) {
      if (el.naturalWidth > 0) {
        setLoaded(true);
      } else {
        setFailed(true);
      }
    } else {
      setLoaded(false);
    }
  }, [src]);

  return (
    <div className={cn("relative overflow-hidden bg-neutral-900", containerClassName)}>
      {(!loaded || !src) && !failed && (
        <div
          aria-hidden="true"
          className={cn(
            "absolute inset-0 animate-pulse bg-gradient-to-br from-neutral-800 via-neutral-900 to-neutral-800",
            skeletonClassName,
          )}
        />
      )}

      {(!src || failed) && (
        <div className="absolute inset-0 flex items-center justify-center bg-neutral-900 text-neutral-600">
          <CarFront className="h-10 w-10" />
        </div>
      )}

      {src && !failed && (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          ref={imgRef}
          src={src}
          alt={alt}
          onLoad={() => setLoaded(true)}
          onError={() => {
            setFailed(true);
            setLoaded(false);
          }}
          className={cn(
            "h-full w-full object-cover transition-opacity duration-300",
            loaded ? "opacity-100" : "opacity-0",
            className,
          )}
        />
      )}
    </div>
  );
}
