"use client";

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { suggestInvoiceProducts } from "@/lib/invoice-product-suggestions";
import type { ProductSuggestion } from "@/lib/invoice-product-match";

export type OrderLine = {
  productId: string; quantity: string; description?: string; selection?: "manual" | "automatic";
};

export function useInvoiceProductSuggestions(lines: OrderLine[], setLines: Dispatch<SetStateAction<OrderLine[]>>) {
  const cache = useRef(new Map<string, ProductSuggestion>());
  const [suggestions, setSuggestions] = useState<Record<string, ProductSuggestion>>({});
  const [message, setMessage] = useState("");
  const [retry, setRetry] = useState(0);
  const descriptionKey = JSON.stringify(lines.map(line => line.description?.trim() ?? ""));

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const descriptions = [...new Set((JSON.parse(descriptionKey) as string[]).filter(value => value.length >= 2))];
      const missing = descriptions.filter(value => !cache.current.has(value));
      let failure = "";
      for (let i = 0; i < missing.length && !cancelled; i += 10) {
        try {
          const result = await suggestInvoiceProducts(missing.slice(i, i + 10));
          if (!result.ok) { failure = result.error; break; }
          for (const suggestion of result.suggestions) cache.current.set(suggestion.description, suggestion);
        } catch { failure = "No se pudieron cargar las sugerencias. Puedes elegir el producto manualmente."; break; }
      }
      if (cancelled) return;
      const current: Record<string, ProductSuggestion> = {};
      for (const description of descriptions) {
        const suggestion = cache.current.get(description);
        if (suggestion) current[description] = suggestion;
      }
      setSuggestions(current);
      setMessage(failure);
      setLines(previous => {
        let changed = false;
        const next = previous.map(line => {
          if (line.selection === "manual") return line;
          const suggestion = current[line.description?.trim() ?? ""];
          const productId = suggestion?.automaticId ?? "";
          if (!suggestion && line.selection !== "automatic") return line;
          if (line.productId === productId && (productId ? line.selection === "automatic" : !line.selection)) return line;
          changed = true;
          return { ...line, productId, selection: productId ? "automatic" as const : undefined };
        });
        return changed ? next : previous;
      });
    }, 450);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [descriptionKey, retry, setLines]);

  return { suggestions, message, retry: () => setRetry(value => value + 1) };
}
