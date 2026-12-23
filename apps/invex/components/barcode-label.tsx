"use client";

import JsBarcode from "jsbarcode";
import { Printer } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import styles from "@/components/barcode-label.module.css";

export type BarcodeSvgProps = {
  value: string;
  height?: number;
  showValue?: boolean;
  className?: string;
  onValidChange?: (valid: boolean) => void;
};

export function BarcodeSvg({ value, height = 44, showValue = false, className, onValidChange }: BarcodeSvgProps) {
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    svg.replaceChildren();
    if (!value.trim()) {
      onValidChange?.(false);
      return;
    }

    let valid = true;
    try {
      JsBarcode(svg, value.trim(), {
        format: "CODE128",
        displayValue: showValue,
        font: "sans-serif",
        fontSize: 10,
        height,
        margin: 0,
        width: 1.2,
        lineColor: "currentColor",
        background: "transparent",
        valid: (result) => { valid = result; },
      });
      onValidChange?.(valid);
    } catch {
      svg.replaceChildren();
      onValidChange?.(false);
    }
  }, [height, onValidChange, showValue, value]);

  return <svg ref={svgRef} role="img" aria-label={`Código de barras ${value}`} className={className} />;
}

export type BarcodeLabelProps = {
  code: string;
  productName: string;
  sku?: string;
  showPrintButton?: boolean;
};

/** Printable 50 × 30 mm sticker with a Code128 barcode and readable values. */
export function BarcodeLabel({ code, productName, sku, showPrintButton = true }: BarcodeLabelProps) {
  const [valid, setValid] = useState(Boolean(code.trim()));

  useEffect(() => {
    return () => {
      if (typeof document !== "undefined") document.body.classList.remove("invex-print-barcode-label");
    };
  }, []);

  function printLabel() {
    if (!valid || typeof window === "undefined") return;
    const body = document.body;
    const clearPrintState = () => body.classList.remove("invex-print-barcode-label");
    body.classList.add("invex-print-barcode-label");
    window.addEventListener("afterprint", clearPrintState, { once: true });
    window.print();
    window.setTimeout(clearPrintState, 60_000);
  }

  return (
    <div className={styles.card}>
      <article className={styles.printable} aria-label={`Etiqueta para ${productName}`}>
        <span className={styles.productName}>{productName.trim() || "Producto sin nombre"}</span>
        <BarcodeSvg value={code} height={42} className={styles.barcode} onValidChange={setValid} />
        {valid ? <span className={styles.code}>{code.trim()}</span> : <span className={styles.invalid}>Código no válido</span>}
        {sku?.trim() && <span className={styles.sku}>{sku.trim()}</span>}
      </article>
      {showPrintButton && (
        <button type="button" onClick={printLabel} disabled={!valid} className={styles.printButton} aria-label={`Imprimir etiqueta de ${productName}`}>
          <Printer aria-hidden="true" className="size-3.5" />Imprimir etiqueta
        </button>
      )}
    </div>
  );
}
