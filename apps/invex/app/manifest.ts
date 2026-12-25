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
    theme_color: "#003bc1",
    icons: [
      { src: "/brand/invex-pwa-blue-v1-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/invex-pwa-blue-v1-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/brand/invex-pwa-blue-v1-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/brand/invex-pwa-blue-v1-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
