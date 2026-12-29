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
  const angle = (params.get("angle") ?? "three-quarter") as
    | "front"
    | "rear"
    | "left"
    | "right"
    | "three-quarter";
  const fx = params.get("fx") !== "0";
  const ao = params.get("ao") !== "0";
  const dof = params.get("dof") !== "0";
  const reflector = params.get("reflector") !== "0";

  return (
    <CarModelViewer
      modelUrl={modelUrl}
      mode="renderer"
      angle={angle}
      ReflectorOn={reflector}
      postProcessing={fx}
      ao={ao}
      dof={dof}
      onReady={() => {
        // @ts-expect-error -- Puppeteer polls this global flag before snapshotting the canvas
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