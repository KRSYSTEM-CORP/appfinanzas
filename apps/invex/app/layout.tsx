import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { cookies } from "next/headers";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://invex.krsystem-corp.com"),
  title: "INVEX · Inventario",
  description: "Sistema independiente de inventario y movimientos de almacén de KR System.",
  applicationName: "INVEX",
  icons: {
    icon: [
      { url: "/brand/invex-icon.svg?v=2", type: "image/svg+xml" },
      { url: "/brand/invex-icon-192.png?v=2", type: "image/png", sizes: "192x192" },
    ],
    apple: [{ url: "/apple-icon2.png", type: "image/png", sizes: "180x180" }],
  },
  appleWebApp: { capable: true, title: "Invex", statusBarStyle: "default" },
  openGraph: {
    type: "website",
    locale: "es_VE",
    url: "/",
    siteName: "Invex",
    title: "INVEX · Inventario",
    description: "Inventario y movimientos de almacén de KR System.",
    images: [{ url: "/brand/invex-share.png", width: 1200, height: 630, alt: "Invex · Inventario y movimientos" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "INVEX · Inventario",
    description: "Inventario y movimientos de almacén de KR System.",
    images: ["/brand/invex-share.png"],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#433ddd",
};

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  const theme = (await cookies()).get("invex_theme")?.value === "dark" ? "dark" : "light";
  return (
    <html lang="es" data-theme={theme} suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
