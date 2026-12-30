import { getSession } from "@/lib/auth";
import { isTrustedInvexOrigin } from "@/lib/request-security";
import { consumeRateLimit } from "@/lib/rate-limit";
import { matchesInvoiceSignature } from "@/lib/invoice-file-signature";
import { parseInvoiceText } from "@/lib/invoice-extraction";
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
  if(active>=2) return reply("La lectura está ocupada. Intenta de nuevo.",503);
  active++;
  try {
    const limit=type==="application/pdf"?16*1024*1024:8*1024*1024;
    const reader=request.body?.getReader();
    if(!reader) return reply("Archivo vacío.",400);
    const chunks:Uint8Array[]=[];let size=0;
    while(true){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>limit){await reader.cancel();return reply("Archivo demasiado grande.",413);}chunks.push(part.value);}
    const bytes=Buffer.concat(chunks);
    if(!matchesInvoiceSignature(bytes,type)) return reply("El archivo no coincide con su formato.",400);
    let text="";
    const images:Buffer[]=[];
    if(type==="application/pdf") {
      const pdfjs=await import("pdfjs-dist/legacy/build/pdf.mjs");
      const loading=pdfjs.getDocument({data:new Uint8Array(bytes),disableFontFace:true,useSystemFonts:false,maxImageSize:20_000_000});
      const doc=await loading.promise;
      try {
        if(doc.numPages>8) return reply("La factura admite hasta 8 páginas.",400);
        for(let n=1;n<=doc.numPages;n++){
          const page=await doc.getPage(n), content=await page.getTextContent();
          const pageText=content.items.map(item=>"str" in item?item.str+(item.hasEOL?"\n":" "):"").join("");
          text+=pageText+"\n";
          if(pageText.trim().length<30){
            if(images.length>=4) return reply("Las facturas escaneadas admiten hasta 4 páginas.",400);
            const base=page.getViewport({scale:1}), viewport=page.getViewport({scale:Math.min(2,1800/Math.max(base.width,base.height))});
            const {createCanvas}=await import("@napi-rs/canvas");
            const canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height));
            await page.render({canvas:canvas as never,canvasContext:canvas.getContext("2d") as never,viewport}).promise;
            images.push(canvas.toBuffer("image/png"));
          }
        }
      } finally {await loading.destroy();}
    } else images.push(bytes);
    if(images.length){
      const {createWorker}=await import("tesseract.js");
      const worker=await createWorker("spa",1,{
        workerPath:requireLocal.resolve("tesseract.js/src/worker-script/node/index.js"),
        langPath:dirname(requireLocal.resolve("@tesseract.js-data/spa/4.0.0/spa.traineddata.gz")),
        cacheMethod:"none",errorHandler:()=>{},
      });
      let timer:ReturnType<typeof setTimeout>|undefined;
      try {
        const reading=async()=>{let result="";for(const image of images)result+="\n"+(await worker.recognize(image)).data.text;return result;};
        text+="\n"+await Promise.race([reading(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error("timeout")),60_000);})]);
      } finally {if(timer)clearTimeout(timer);await worker.terminate();}
    }
    return Response.json({fields:parseInvoiceText(text),readable:text.trim().length>0},{headers});
  } catch {return reply("No se pudo leer la factura. Puedes completar los datos manualmente.",422);}
  finally {active--;}
}
