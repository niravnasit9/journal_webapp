import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ProfitPulse — Trading Journal",
    short_name: "ProfitPulse",
    description: "Institutional multi-market trading journal for Global (USD) & Domestic (INR) traders.",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#0b0f17",
    theme_color: "#2563eb",
    orientation: "portrait-primary",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/icon.svg",
        sizes: "512x512",
        type: "image/svg+xml",
        purpose: "maskable",
      },
    ],
  };
}
