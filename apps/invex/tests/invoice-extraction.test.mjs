import test from "node:test";
import assert from "node:assert/strict";
import { parseInvoiceText } from "../lib/invoice-extraction.ts";
import { validateInvoiceFields } from "../lib/invoice-review.ts";
test("extrae campos y conserva descripciones para revisión",()=>{
  assert.deepEqual(parseInvoiceText("Proveedor: Central\nFecha: 12/12/2026\nFactura: 000123\nControl: 00456\nDescripción\nTornillo | 2\nArandela | 3,5\nTotal: 100"),{
    supplierName:"Central",supplierTaxId:"",supplierTaxAddress:"",invoiceDate:"2026-12-12",invoiceReference:"000123",controlNumber:"00456",descriptions:["Tornillo","Arandela"],quantities:["2","3.5"]
  });
});
test("no inventa datos ni acepta fechas imposibles",()=>{
  const f=parseInvoiceText("Fecha: 31/02/2026\nTexto ilegible");
  assert.equal(f.invoiceDate,"");assert.equal(f.supplierName,"");assert.deepEqual(f.descriptions,[]);
});

test("reconoce etiquetas sin dos puntos y columnas habituales de factura venezolana", () => {
  const f = parseInvoiceText("Distribuidora Central C.A.\nRIF J-12345678-9\nDirección fiscal Avenida Bolívar 12\nFecha de emisión 05/12/2026\nNúmero de factura 00001234\nNúmero de control 00-00004567\nCantidad Descripción Precio Importe\n2 Tornillo 12,00 24,00\n3 Arandela 5,00 15,00\nTOTAL 39,00");
  assert.equal(f.supplierName, "Distribuidora Central C.A.");
  assert.equal(f.supplierTaxId, "J-12345678-9");
  assert.equal(f.supplierTaxAddress, "Avenida Bolívar 12");
  assert.equal(f.invoiceDate, "2026-12-05");
  assert.equal(f.invoiceReference, "00001234");
  assert.equal(f.controlNumber, "00-00004567");
  assert.deepEqual(f.descriptions, ["Tornillo", "Arandela"]);
  assert.deepEqual(f.quantities, ["2", "3"]);
});
test("extrae cantidades después de la descripción y deja vacíos los datos desconocidos", () => {
  const f = parseInvoiceText("Proveedor: Central\nDescripción Cantidad Precio Importe\nTornillo 4 12,00 48,00\nTotal 48,00");
  assert.deepEqual(f.descriptions, ["Tornillo"]);
  assert.deepEqual(f.quantities, ["4"]);
  assert.equal(f.supplierTaxId, "");
});
test("usa las columnas de la tabla sin incorporar precios en la descripción", () => {
  const f = parseInvoiceText("Cantidad | Descripción | Precio | Importe\n2 | Tornillo | 12,00 | 24,00\n3 | Arandela | 5,00 | 15,00\nTOTAL 39,00");
  assert.deepEqual(f.descriptions, ["Tornillo", "Arandela"]);
  assert.deepEqual(f.quantities, ["2", "3"]);
});
test("no utiliza los datos fiscales del cliente como proveedor", () => {
  const f = parseInvoiceText("Ferretería El Sol\nRIF J-12345678-9\nDirección fiscal Calle 1\nCliente: Comprador\nRIF V-87654321-0\nDirección fiscal Calle 2");
  assert.equal(f.supplierName, "Ferretería El Sol");
  assert.equal(f.supplierTaxId, "J-12345678-9");
  assert.equal(f.supplierTaxAddress, "Calle 1");
  const missing = parseInvoiceText("Factura electrónica\nCliente: Comprador\nRIF V-87654321-0");
  assert.equal(missing.supplierTaxId, "");
});
test("valida y normaliza los datos antes de guardar una factura", () => {
  const fields = { supplierName: "Central", supplierTaxId: "j123456789", supplierTaxAddress: "Calle 1",
    invoiceDate: "2026-12-12", invoiceReference: "000123", controlNumber: "00-456",
    descriptions: ["Tornillo"], quantities: ["2,5"] };
  assert.equal(validateInvoiceFields(fields).supplierTaxId, "J-12345678-9");
  assert.deepEqual(validateInvoiceFields(fields).quantities, ["2.5"]);
  for (const change of [{ invoiceDate: "2026-02-31" }, { supplierTaxId: "" }, { quantities: ["0"] },
    { descriptions: [] }, { quantities: ["1", "2"] }, { controlNumber: "" }]) {
    assert.equal(validateInvoiceFields({ ...fields, ...change }), null);
  }
});
