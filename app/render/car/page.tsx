// app/render/car/page.tsx
"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import CarModelViewer from "@/components/CarModelViewer/CarModelViewer";

/**
 * Reads the query params, so it must be the component inside <Suspense>.
 * A component calling useSearchParams() during static prerender opts the whole
 * route out of being statically generated unless a boundary above it catches
 * that bailout — without this the production build fails with
 * "useSearchParams() should be wrapped in a suspense boundary".
 */
function RenderCarInner() {
  const params = useSearchParams();
  const modelUrl = params.get("modelUrl") ?? "";
  const angle = (params.get("angle") ?? "three-quarter") as any;

  return (
    <CarModelViewer
      modelUrl={modelUrl}
      mode="renderer"
      angle={angle}
      onReady={() => {
        // @ts-ignore
        window.__renderReady = true;
      }}
    />
  );
}

export default function RenderCarPage() {
  return (
    <Suspense fallback={null}>
      <RenderCarInner />
    </Suspense>
  );
}