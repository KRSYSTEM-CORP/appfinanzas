import test from "node:test";
import assert from "node:assert/strict";
import { hasLargeInvoiceImage } from "../lib/pdf-invoice-image.ts";

const ops = { save: 1, restore: 2, transform: 3, paintImageXObject: 4, paintInlineImageXObject: 5,
  paintImageXObjectRepeat: 6, paintInlineImageXObjectGroup: 7 };
test("un logo no activa OCR, una imagen de página sí", () => {
  assert.equal(hasLargeInvoiceImage([1,3,4,2], [[],[20,0,0,20,0,0],[],[]], ops, 60000), false);
  assert.equal(hasLargeInvoiceImage([1,3,4,2], [[],[200,0,0,300,0,0],[],[]], ops, 60000), true);
  assert.equal(hasLargeInvoiceImage([1,3,2,4], [[],[200,0,0,300,0,0],[],[]], ops, 60000), false);
});
