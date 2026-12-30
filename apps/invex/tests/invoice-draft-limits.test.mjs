import test from "node:test";
import assert from "node:assert/strict";
import { emptyInvoiceDraft, invoiceDraftHasData, discardInvoiceDraft } from "../lib/invoice-draft.ts";
import { invoiceImageWithinLimits, readInvoiceBody } from "../lib/invoice-read-limits.ts";

test("cancelar sustitución o retiro conserva toda la edición", () => {
  const draft = {supplier:"Proveedor A",invoiceDate:"2026-12-12",reference:"A",control:"123",hasFile:true,
    lines:[{productId:"p1",quantity:"3",description:"Tornillos corregidos"}]};
  assert.equal(discardInvoiceDraft(draft,false),draft);
  assert.deepEqual(discardInvoiceDraft(draft,true),emptyInvoiceDraft());
  assert.equal(draft.lines[0].description,"Tornillos corregidos");
});
test("identifica cambios manuales antes del primer archivo", () => {
  const draft=emptyInvoiceDraft();
  assert.equal(invoiceDraftHasData(draft),false);
  draft.lines[0].quantity="2";
  assert.equal(invoiceDraftHasData(draft),true);
  assert.equal(discardInvoiceDraft(draft,false),draft);
});
function jpeg(width,height) {
  const b=Buffer.from([0xff,0xd8,0xff,0xc0,0,8,8,0,0,0,0,0]);
  b.writeUInt16BE(height,7);b.writeUInt16BE(width,9);return b;
}
function webp(width,height) {
  const b=Buffer.alloc(26);b.write("RIFF",0);b.writeUInt32LE(18,4);b.write("WEBPVP8L",8);
  b.writeUInt32LE(5,16);b[20]=0x2f;b.writeUInt32LE(((height-1)<<14)|(width-1),21);return b;
}
test("rechaza dimensiones excesivas y cabeceras truncadas",()=>{
  assert.equal(invoiceImageWithinLimits(jpeg(2000,3000),"image/jpeg"),true);
  assert.equal(invoiceImageWithinLimits(jpeg(8000,8000),"image/jpeg"),false);
  assert.equal(invoiceImageWithinLimits(jpeg(10,10).subarray(0,8),"image/jpeg"),false);
  assert.equal(invoiceImageWithinLimits(webp(2000,3000),"image/webp"),true);
  assert.equal(invoiceImageWithinLimits(webp(9000,9000),"image/webp"),false);
  const animated=webp(10,10);animated.write("ANMF",12);
  assert.equal(invoiceImageWithinLimits(animated,"image/webp"),false);
});
test("lectura limita bytes y termina solicitudes lentas",async()=>{
  assert.equal((await readInvoiceBody(new Request("http://localhost",{method:"POST",body:"hola"}),4)).toString(),"hola");
  await assert.rejects(readInvoiceBody(new Request("http://localhost",{method:"POST",body:"hola"}),3),e=>e.status===413);
  const body=new ReadableStream({start(){},cancel(){}});
  const request=new Request("http://localhost",{method:"POST",body,duplex:"half"});
  await assert.rejects(readInvoiceBody(request,100,30),e=>e.status===408);
});

test("deadline cancela operaciones asíncronas que no terminan", async () => {
  const {withinInvoiceDeadline}=await import("../lib/invoice-read-limits.ts");
  let cancelled=false;
  await assert.rejects(withinInvoiceDeadline(new Promise(()=>{}),Date.now()+25,()=>{cancelled=true;}),e=>e.status===408);
  assert.equal(cancelled,true);
  assert.equal(await withinInvoiceDeadline(Promise.resolve("ok"),Date.now()+1000),"ok");
});
