import test from "node:test";
import assert from "node:assert/strict";
import { parseInvoiceText } from "../lib/invoice-extraction.ts";
test("extrae campos y conserva descripciones para revisión",()=>{
  assert.deepEqual(parseInvoiceText("Proveedor: Central\nFecha: 12/12/2026\nFactura: 000123\nControl: 00456\nDescripción\nTornillo | 2\nArandela | 3,5\nTotal: 100"),{
    supplierName:"Central",invoiceDate:"2026-12-12",invoiceReference:"000123",controlNumber:"00456",descriptions:["Tornillo","Arandela"],quantities:["2","3.5"]
  });
});
test("no inventa datos ni acepta fechas imposibles",()=>{
  const f=parseInvoiceText("Fecha: 31/02/2026\nTexto ilegible");
  assert.equal(f.invoiceDate,"");assert.equal(f.supplierName,"");assert.deepEqual(f.descriptions,[]);
});
