import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { cookies } from "next/headers";
import "./globals.css";

export const metadata: Metadata = {
  title: "INVEX · Inventario",
  description: "Sistema independiente de inventario y movimientos de almacén para Invex.",
  applicationName: "INVEX",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f5f7fa",
};

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  const theme = (await cookies()).get("invex_theme")?.value === "dark" ? "dark" : "light";
  return (
    <html lang="es" data-theme={theme} suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
