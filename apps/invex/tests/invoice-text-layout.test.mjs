import test from "node:test";
import assert from "node:assert/strict";
import { invoiceLayoutText } from "../lib/invoice-text-layout.ts";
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
