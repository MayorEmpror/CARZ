import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "AutoLink — Drive. Connect. Grow.",
    short_name: "AutoLink",
    description:
      "Rent cars, hire drivers, inspect vehicles in 3D, and track live trips with instant notifications.",
    start_url: "/showroom",
    display: "standalone",
    orientation: "portrait-primary",
    background_color: "#09090b",
    theme_color: "#09090b",
    icons: [
      {
        src: "/logo.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  };
}
