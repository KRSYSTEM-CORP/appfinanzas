import test from "node:test";
import assert from "node:assert/strict";
import { estimateInvoiceSkew, invoiceLayoutText } from "../lib/invoice-text-layout.ts";
import { parseInvoiceText } from "../lib/invoice-extraction.ts";

test("reconstruye columnas desordenadas sin incorporar los datos administrativos", () => {
  const cell = (text,x,y,width) => ({text,x,y,width,height:10});
  const layout = invoiceLayoutText([
    cell("Cantidad",220,10,40),cell("3",220,30,8),cell("Descripción",10,10,65),
    cell("Tornillo",10,20,40),cell("acero",54,20,25),cell("2",220,20,8),
    cell("Arandela",10,30,45),cell("Tipo de cambio",10,40,80),cell("36,50",220,40,30),
  ]);
  assert.match(layout,/Tornillo acero \| 2/);
  const fields = parseInvoiceText("Proveedor: Central",layout);
  assert.deepEqual(fields.descriptions,["Tornillo acero","Arandela"]);
  assert.deepEqual(fields.quantities,["2","3"]);
});

test("no interpreta títulos de recepción ni cantidades de textos administrativos", () => {
  const fields = parseInvoiceText("Descripción de la factura\nRecepción de producto 1\nDescripción\nEntrega en almacén 12\nTipo de cambio 36,50\nProducto 8");
  assert.deepEqual(fields.descriptions,[]);
});

test("agrupa palabras de una misma línea con distintas alturas y no mezcla renglones", () => {
  const cells = [
    { text: "Tornillo", x: 10, y: 20, width: 38, height: 10 },
    { text: "acero", x: 52, y: 24, width: 25, height: 13 },
    { text: "2", x: 180, y: 21, width: 8, height: 9 },
    { text: "Arandela", x: 10, y: 39, width: 44, height: 10 },
    { text: "3", x: 180, y: 40, width: 8, height: 9 },
  ];
  assert.equal(invoiceLayoutText(cells), "Tornillo acero | 2\nArandela | 3");
});

test("corrige la inclinación de la fotografía antes de agrupar columnas", () => {
  const baselines = [
    { x0: 0, y0: 30, x1: 200, y1: 24 },
    { x0: 0, y0: 50, x1: 200, y1: 44 },
    { x0: 0, y0: 70, x1: 200, y1: 64 },
    { x0: 0, y0: 10, x1: 200, y1: 80 },
  ];
  const skew = estimateInvoiceSkew(baselines);
  assert.equal(skew, -0.03);
  assert.equal(estimateInvoiceSkew(baselines.slice(0, 2)), 0);
  const cells = [
    { text: "Descripción", x: 0, y: 30, width: 65, height: 10 },
    { text: "Cant.", x: 200, y: 24, width: 30, height: 10 },
    { text: "Tornillo", x: 0, y: 50, width: 45, height: 10 },
    { text: "2", x: 200, y: 44, width: 8, height: 10 },
  ];
  assert.equal(invoiceLayoutText(cells, skew), "Descripción | Cant.\nTornillo | 2");
});

test("lee los datos de la factura en columnas y excluye los del cliente", () => {
  const layout = [
    "Proveedor: Central Industrial C.A. | RIF: J-12345678-9",
    "Dirección fiscal: Avenida Bolívar 12 | Fecha de emisión: 05/12/2026",
    "Nº factura: 00001234 | Nº control: 00-00004567",
    "Cliente: Otra Empresa | RIF: V-87654321-0",
    "Código | Descripción | U/M | Cant. | P.Unit. | Importe",
    "A001 | Tornillo acero | UND | 2 | 12,00 | 24,00",
    "Tipo de cambio | 36,50",
  ].join("\n");
  const f = parseInvoiceText("OCR en orden de lectura", layout);
  assert.equal(f.supplierName, "Central Industrial C.A.");
  assert.equal(f.supplierTaxId, "J-12345678-9");
  assert.equal(f.supplierTaxAddress, "Avenida Bolívar 12");
  assert.equal(f.invoiceDate, "2026-12-05");
  assert.equal(f.invoiceReference, "00001234");
  assert.equal(f.controlNumber, "00-00004567");
  assert.deepEqual(f.descriptions, ["Tornillo acero"]);
  assert.deepEqual(f.quantities, ["2"]);
});

test("asocia etiquetas con valores en la fila inferior de cada columna", () => {
  const layout = [
    "Proveedor: | RIF: | Fecha de emisión:",
    "Central Industrial C.A. | J-12345678-9 | 05/12/2026",
    "Número de factura: | Número de control:",
    "00001234 | 00-00004567",
    "Dirección fiscal: | Avenida Bolívar 12",
    "Descripción | Cantidad",
    "Tornillo acero | 2",
  ].join("\n");
  const f = parseInvoiceText("OCR sin orden", layout);
  assert.equal(f.supplierName, "Central Industrial C.A.");
  assert.equal(f.supplierTaxId, "J-12345678-9");
  assert.equal(f.invoiceDate, "2026-12-05");
  assert.equal(f.invoiceReference, "00001234");
  assert.equal(f.controlNumber, "00-00004567");
  assert.equal(f.supplierTaxAddress, "Avenida Bolívar 12");
  assert.deepEqual(f.descriptions, ["Tornillo acero"]);
});
