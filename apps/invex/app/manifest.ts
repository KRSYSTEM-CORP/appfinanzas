import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Invex · Inventario",
    short_name: "Invex",
    description: "Sistema de inventario y movimientos de almacén de KR System.",
    lang: "es-VE",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f5f7fb",
    theme_color: "#433ddd",
    icons: [
      { src: "/brand/invex-icon-192.png?v=2", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/invex-icon-512.png?v=2", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/brand/invex-maskable-192.png?v=2", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/brand/invex-maskable-512.png?v=2", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
