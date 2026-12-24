"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import { INVEX_SIGNUP_ACTION } from "@/lib/turnstile-policy";

type TurnstileGlobal = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
      size: "flexible";
    }
  ) => string;
};

export function RegistrationTurnstile({
  onVerify,
}: {
  onVerify: (token: string) => void;
}) {
const siteKey = process.env.NEXT_PUBLIC_INVEX_TURNSTILE_SITE_KEY;
  const containerRef = useRef<HTMLDivElement>(null);
  const renderedRef = useRef(false);
  const [scriptLoaded, setScriptLoaded] = useState(false);

  useEffect(() => {
    if (!siteKey || !scriptLoaded || renderedRef.current || !containerRef.current) return;
    const turnstile = (window as unknown as { turnstile?: TurnstileGlobal }).turnstile;
    if (!turnstile) return;
    renderedRef.current = true;
    turnstile.render(containerRef.current, {
      sitekey: siteKey,
      action: INVEX_SIGNUP_ACTION,
      callback: onVerify,
      "expired-callback": () => onVerify(""),
      "error-callback": () => onVerify(""),
      size: "flexible",
    });
  }, [onVerify, scriptLoaded, siteKey]);

  if (!siteKey) return null;

  return (
    <div className="rounded-xl border border-line bg-surface-soft/50 px-3 py-3">
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js"
        async
        defer
        onReady={() => setScriptLoaded(true)}
      />
      <div ref={containerRef} className="w-full" />
    </div>
  );
}
