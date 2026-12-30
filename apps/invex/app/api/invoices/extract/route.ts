import { getSession } from "@/lib/auth";
import { isTrustedInvexOrigin } from "@/lib/request-security";
import { consumeRateLimit } from "@/lib/rate-limit";
import { matchesInvoiceSignature } from "@/lib/invoice-file-signature";
import { InvoiceReadError, readInvoiceBody, invoiceImageWithinLimits, withinInvoiceDeadline } from "@/lib/invoice-read-limits";
import { parseInvoiceText } from "@/lib/invoice-extraction";
import { invoiceLayoutText, type InvoiceTextCell } from "@/lib/invoice-text-layout";
import { createRequire } from "node:module";
import { dirname } from "node:path";
export const runtime="nodejs";
const requireLocal=createRequire(process.cwd()+"/package.json");
let active=0;
const headers={"Cache-Control":"no-store"};
function reply(error:string,status:number){return Response.json({error},{status,headers});}
export async function POST(request:Request) {
  const session=await getSession();
  if(!session || !session.canManagePurchases) return reply("Acceso denegado.",403);
  if(!isTrustedInvexOrigin(request.headers.get("origin"))) return reply("Origen no permitido.",403);
  const type=request.headers.get("content-type")?.split(";")[0].toLowerCase() || "";
  if(!["application/pdf","image/jpeg","image/webp"].includes(type)) return reply("Formato no admitido.",400);
  if(!await consumeRateLimit("invoice-extract",session.companyId+":"+session.userId,20,900_000)) return reply("Espera antes de volver a leer otra factura.",429);
  if(active>=1) return reply("La lectura está ocupada. Intenta de nuevo.",503);
  active++;
  const deadline=Date.now()+75_000;
  try {
    const limit=type==="application/pdf"?16*1024*1024:8*1024*1024;
    const bytes=await readInvoiceBody(request,limit);
    if(!matchesInvoiceSignature(bytes,type)) return reply("El archivo no coincide con su formato.",400);
    if(type!=="application/pdf" && !invoiceImageWithinLimits(bytes,type)) return reply("La imagen supera los límites o tiene un formato no admitido.",400);
    let text="";
    const layoutPages:string[]=[];
    const images:Buffer[]=[];
    if(type==="application/pdf") {
      const pdfjs=await withinInvoiceDeadline(import("pdfjs-dist/legacy/build/pdf.mjs"),deadline);
      const loading=pdfjs.getDocument({data:new Uint8Array(bytes),disableFontFace:true,useSystemFonts:false,maxImageSize:20_000_000});
      let destroyed=false;
      const destroy=()=>{if(!destroyed){destroyed=true;void loading.destroy().catch(()=>{});}};
      try {
        const doc=await withinInvoiceDeadline(loading.promise,deadline,destroy);
        if(doc.numPages>8) return reply("La factura admite hasta 8 páginas.",400);
        for(let n=1;n<=doc.numPages;n++){
          const page=await withinInvoiceDeadline(doc.getPage(n),deadline,destroy), content=await withinInvoiceDeadline(page.getTextContent(),deadline,destroy);
          const pageText=content.items.map(item=>"str" in item?item.str+(item.hasEOL?"\n":" "):"").join("");
          text+=pageText+"\n";
          const transform=page.getViewport({scale:1}).transform;
          const cells:InvoiceTextCell[]=[];
          for(const item of content.items){
            if(!("str" in item) || !item.str.trim()) continue;
            const t=pdfjs.Util.transform(transform,item.transform);
            cells.push({text:item.str,x:t[4],y:t[5],width:item.width,height:Math.hypot(t[2],t[3]) || item.height});
          }
          layoutPages.push(invoiceLayoutText(cells) || pageText);
          if(text.length>200_000) return reply("La factura contiene demasiado texto.",400);
          if(pageText.trim().length<30){
            if(images.length>=4) return reply("Las facturas escaneadas admiten hasta 4 páginas.",400);
            const base=page.getViewport({scale:1}), viewport=page.getViewport({scale:Math.min(2,1800/Math.max(base.width,base.height))});
            const {createCanvas}=await withinInvoiceDeadline(import("@napi-rs/canvas"),deadline,destroy);
            const canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height));
            const render=page.render({canvas:canvas as never,canvasContext:canvas.getContext("2d") as never,viewport});
            await withinInvoiceDeadline(render.promise,deadline,()=>{render.cancel();destroy();});
            images.push(canvas.toBuffer("image/png"));
          }
        }
      } finally {destroy();}
    } else images.push(bytes);
    if(images.length){
      const {createWorker}=await withinInvoiceDeadline(import("tesseract.js"),deadline);
      const initializing=createWorker("spa",1,{
        workerPath:requireLocal.resolve("tesseract.js/src/worker-script/node/index.js"),
        langPath:dirname(requireLocal.resolve("@tesseract.js-data/spa/4.0.0/spa.traineddata.gz")),
        cacheMethod:"none",errorHandler:()=>{},
      });
      const worker=await withinInvoiceDeadline(initializing,deadline,()=>{
        // The library exposes the worker only once initialization resolves.
        void initializing.then(w=>w.terminate()).catch(()=>{});
      });
      try {
        for(const image of images) {
          const result=await withinInvoiceDeadline(worker.recognize(image, {}, {text:true,blocks:true}),deadline,()=>{void worker.terminate().catch(()=>{});});
          text+="\n"+result.data.text;
          const cells:InvoiceTextCell[]=[];
          for(const block of result.data.blocks ?? []) for(const paragraph of block.paragraphs)
            for(const line of paragraph.lines) for(const word of line.words){
              const b=word.bbox;
              cells.push({text:word.text,x:b.x0,y:b.y1,width:b.x1-b.x0,height:b.y1-b.y0});
            }
          layoutPages.push(invoiceLayoutText(cells) || result.data.text);
          if(text.length>200_000) return reply("La factura contiene demasiado texto.",400);
        }
      } finally {void worker.terminate().catch(()=>{});}
    }
    return Response.json({fields:parseInvoiceText(text,layoutPages.join("\n")),readable:text.trim().length>0},{headers});
  } catch (error) {
    if(error instanceof InvoiceReadError) return reply(error.message,error.status);
    return reply("No se pudo leer la factura. Puedes completar los datos manualmente.",422);}
  finally {active--;}
}
