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

test("ignora datos administrativos posteriores a las líneas de productos", () => {
  const f = parseInvoiceText("Proveedor: Central\nDescripción Cantidad Precio Importe\nTornillo acero 10 mm 2 12,00 24,00\nArandela zinc 3 5,00 15,00\nTipo de cambio 36,50\nFecha de tasa 12/12/2026\nComentarios\nEntrega en almacén\nObservaciones: revisar\nRecepción de producto");
  assert.deepEqual(f.descriptions, ["Tornillo acero 10 mm", "Arandela zinc"]);
  assert.deepEqual(f.quantities, ["2", "3"]);
});

test("no convierte etiquetas o texto libre en productos sin cantidad", () => {
  const f = parseInvoiceText("Descripción\nTipo de cambio\nFecha de tasa\nComentarios\nObservaciones\nRecepción de producto\nTotal 100");
  assert.deepEqual(f.descriptions, []);
  assert.deepEqual(f.quantities, []);
});

test("no confunde la fecha de tasa con la fecha de factura", () => {
  const f = parseInvoiceText("Fecha de tasa 05/12/2026\nFecha de vencimiento 06/12/2026\nFecha de emisión 04/12/2026");
  assert.equal(f.invoiceDate, "2026-12-04");
  assert.equal(parseInvoiceText("Fecha de tasa 05/12/2026").invoiceDate, "");
});

test("asocia columnas posicionadas aunque el encabezado esté en un solo tramo", () => {
  const f = parseInvoiceText("Proveedor: Central", "Código Descripción Cantidad Precio Importe\nA123 | Tornillo | 2 | 12,00 | 24,00\nTotal 24,00");
  assert.deepEqual(f.descriptions, ["Tornillo"]);
  assert.deepEqual(f.quantities, ["2"]);
});

test("reconoce abreviaturas de columnas y descripciones que ocupan dos líneas", () => {
  const f = parseInvoiceText([
    "Código | Descripción | U/M | Cant. | P.Unit. | Importe",
    "A001 | Tornillo acero | UND | 2 | 12,00 | 24,00",
    "Total 24,00",
    "Observaciones: entregar mañana",
  ].join("\n"));
  assert.deepEqual(f.descriptions, ["Tornillo acero"]);
  assert.deepEqual(f.quantities, ["2"]);
  const wrapped = parseInvoiceText("Descripción Cantidad Precio Importe\nTornillo de acero inoxidable\ncabeza hexagonal 2 12,00 24,00\nTotal 24,00");
  assert.deepEqual(wrapped.descriptions, ["Tornillo de acero inoxidable cabeza hexagonal"]);
  assert.deepEqual(wrapped.quantities, ["2"]);
});

test("reconoce encabezados distribuidos en varias líneas sin convertir etiquetas en productos", () => {
  const f = parseInvoiceText("Descripción\nCantidad\nPrecio unitario\nImporte\nTornillo acero 2 12,00 24,00\nComentarios\nEntrega 12");
  assert.deepEqual(f.descriptions, ["Tornillo acero"]);
  assert.deepEqual(f.quantities, ["2"]);
});

test("no rellena proveedor con otra etiqueta ni toma el RIF del cliente", () => {
  const f = parseInvoiceText("Proveedor:\nRIF:\nCliente: Comprador\nRIF V-87654321-0");
  assert.equal(f.supplierName, "");
  assert.equal(f.supplierTaxId, "");
});

test("recupera títulos de factura separados y controles junto a otras columnas", () => {
  const f = parseInvoiceText([
    "Avenida Industrial 12 Nº de control",
    "00-1234567",
    "RIF J-12345678-9",
    "Distribuidora Central, C.A.",
    "Cliente: Comprador",
    "Factura",
    "Crédito",
    "# 12345",
    "Fecha: 05/12/2026",
  ].join("\n"));
  assert.equal(f.supplierName, "Distribuidora Central, C.A.");
  assert.equal(f.supplierTaxAddress, "Avenida Industrial 12");
  assert.equal(f.controlNumber, "00-1234567");
  assert.equal(f.invoiceReference, "12345");
});

test("ignora una etiqueta de control sin un número de control válido próximo", () => {
  const f = parseInvoiceText("Proveedor: Central\nControl\nFecha: 05/12/2026\nTotal 25,00");
  assert.equal(f.controlNumber, "");
});

test("recupera filas si OCR pierde los dos primeros títulos de una tabla clara", () => {
  const layout = [
    "Códgio Descrpión | Cant. | Precio | Total",
    "A123 | Tornillo acero | 2 | 12,00 | 24,00",
    "Total 24,00",
  ].join("\n");
  const f = parseInvoiceText("", layout);
  assert.deepEqual(f.descriptions, ["Tornillo acero"]);
  assert.deepEqual(f.quantities, ["2"]);
  assert.deepEqual(parseInvoiceText("Texto ilegible Cant.").descriptions, []);
});

test("une la dirección fiscal del emisor cuando continúa en la siguiente línea", () => {
  const f = parseInvoiceText("Dirección fiscal\nAv. Central, Local 12, Piso 1\nUrb. Norte, Ciudad, Estado, Zona Postal 1234\nRIF: J-12345678-9\nCliente: Ejemplo\nDirección: Calle del cliente");
  assert.match(f.supplierTaxAddress, /Av\. Central.*Urb\. Norte.*1234/);
  assert.doesNotMatch(f.supplierTaxAddress, /cliente/i);
});
