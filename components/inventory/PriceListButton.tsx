"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PRICE_LIST_TIERS, getPriceListTiers } from "@/lib/price-list-tiers";
import { PRICE_TIER_LABELS, type PriceTier } from "@/lib/pricing";
import type { PriceListProduct } from "@/lib/price-list-pdf";
import type { DeliveryNoteCompany } from "@/lib/delivery-note";
import type { ReferenceCurrency } from "@prisma/client";

const loadPriceList = () => import("@/lib/price-list-pdf");

export function PriceListButton({ products, company, referenceCurrency, className }: {
  products: PriceListProduct[];
  company: DeliveryNoteCompany;
  referenceCurrency: ReferenceCurrency;
  className?: string;
}) {
  const available = PRICE_LIST_TIERS.filter((tier) =>
    products.some((product) => getPriceListTiers(product, [tier]).length > 0)
  );
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<PriceTier[]>(available);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState<"list" | "catalog" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const matching = products.filter((product) => !excluded.has(product.id) && getPriceListTiers(product, selected).length > 0);
  const visibleProducts = products.filter((product) =>
    `${product.name} ${product.category ?? ""}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
  );

  function toggleProduct(id: string) {
    setExcluded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggle(tier: PriceTier) {
    setSelected((current) => current.includes(tier) ? current.filter((t) => t !== tier) : [...current, tier]);
    setError(null);
  }

  async function download(kind: "list" | "catalog") {
    if (!matching.length) return;
    setBusy(kind);
    setError(null);
    try {
      const pdf = await loadPriceList();
      const doc = kind === "list"
        ? await pdf.buildPriceListPDF(matching, company, referenceCurrency, selected)
        : await pdf.buildCatalogPDF(await pdf.loadCatalogImages(matching), company, referenceCurrency, selected);
      doc.save(kind === "list" ? "lista-de-precios.pdf" : "catalogo-de-productos.pdf");
      setOpen(false);
    } catch {
      setError("No se pudo generar el PDF. Intenta nuevamente.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <Button type="button" variant="outline" size="lg" className={className} onClick={() => { setOpen(true); setError(null); }}>
        Lista de precios
      </Button>
      <Dialog open={open} onOpenChange={(value) => { if (!busy) setOpen(value); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Lista de precios</DialogTitle>
            <DialogDescription>Selecciona los precios que quieres incluir. Los precios por cantidad muestran su mínimo de compra.</DialogDescription>
          </DialogHeader>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 font-semibold">Precios a incluir</legend>
            {PRICE_LIST_TIERS.map((tier) => (
              <label key={tier} className="flex items-center gap-3 rounded-lg bg-muted px-3 py-2.5">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={selected.includes(tier) && available.includes(tier)}
                  disabled={!available.includes(tier) || busy !== null}
                  onChange={() => toggle(tier)}
                />
                <span>{PRICE_TIER_LABELS[tier]}</span>
                {!available.includes(tier) && <span className="ml-auto text-xs text-muted-foreground">Sin configurar</span>}
              </label>
            ))}
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="mb-2 font-semibold">Productos a incluir</legend>
            <input
              type="search"
              aria-label="Buscar productos"
              placeholder="Buscar producto o categoría"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            />
            <div className="flex gap-3 text-sm">
              <button type="button" className="text-primary underline" onClick={() => setExcluded(new Set())}>Todos</button>
              <button type="button" className="text-primary underline" onClick={() => setExcluded(new Set(products.map((p) => p.id)))}>Ninguno</button>
            </div>
            <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border p-2">
              {visibleProducts.map((product) => (
                <label key={product.id} className="flex items-center gap-2 px-1 py-1 text-sm">
                  <input type="checkbox" className="size-4 accent-primary" checked={!excluded.has(product.id)} onChange={() => toggleProduct(product.id)} />
                  <span>{product.name}{product.category ? ` · ${product.category}` : ""}</span>
                </label>
              ))}
              {!visibleProducts.length && <p className="text-sm text-muted-foreground">Sin resultados.</p>}
            </div>
          </fieldset>
          <p className="text-xs text-muted-foreground">{matching.length} productos con precios seleccionados.</p>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy !== null || !matching.length} onClick={() => download("catalog")}>
              {busy === "catalog" ? "Generando..." : "Catálogo PDF"}
            </Button>
            <Button type="button" disabled={busy !== null || !matching.length} onClick={() => download("list")}>
              {busy === "list" ? "Generando..." : "Lista PDF"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
