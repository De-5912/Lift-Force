import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Liftwork — Elevator Manpower Marketplace",
    short_name: "Liftwork",
    description:
      "Connect elevator companies, certified technicians and manpower vendors across India.",
    start_url: "/",
    display: "standalone",
    background_color: "#f5f7f4",
    theme_color: "#214b3f",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "maskable",
      },
    ],
  };
}
