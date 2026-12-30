"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import { INVEX_SIGNUP_ACTION } from "@/lib/turnstile-policy";

type WidgetSize = "flexible" | "compact";
type TurnstileGlobal = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
      size: WidgetSize;
    }
  ) => string;
  remove: (widgetId: string) => void;
};

export function RegistrationTurnstile({ onVerify }: { onVerify: (token: string) => void }) {
  const siteKey = process.env.NEXT_PUBLIC_INVEX_TURNSTILE_SITE_KEY;
  const containerRef = useRef<HTMLDivElement>(null);
  const verifyRef = useRef(onVerify);
  const [scriptLoaded, setScriptLoaded] = useState(false);
  const [size, setSize] = useState<WidgetSize | null>(null);

  useEffect(() => { verifyRef.current = onVerify; }, [onVerify]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    // A flexible widget needs at least 300px, even inside a narrower container.
    const measure = () => setSize(container.getBoundingClientRect().width >= 300 ? "flexible" : "compact");
    measure();
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(measure);
      observer.observe(container);
      return () => observer.disconnect();
    }
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [siteKey]);

  useEffect(() => {
    const container = containerRef.current;
    const turnstile = (window as unknown as { turnstile?: TurnstileGlobal }).turnstile;
    if (!siteKey || !scriptLoaded || !size || !container || !turnstile) return;
    // Changing size creates a new challenge. Invalidate the old token first.
    verifyRef.current("");
    let active = true;
    const widgetId = turnstile.render(container, {
      sitekey: siteKey,
      action: INVEX_SIGNUP_ACTION,
      callback: token => { if (active) verifyRef.current(token); },
      "expired-callback": () => { if (active) verifyRef.current(""); },
      "error-callback": () => { if (active) verifyRef.current(""); },
      size,
    });
    return () => { active = false; turnstile.remove(widgetId); };
  }, [siteKey, scriptLoaded, size]);

  if (!siteKey) return null;

  return (
    <div className="min-w-0 rounded-xl border border-line bg-surface-soft/50 px-3 py-3">
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        async
        defer
        onReady={() => setScriptLoaded(true)}
      />
      <div ref={containerRef} className="w-full min-w-0" />
    </div>
  );
}
