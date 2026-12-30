"use client";
import { attachInvoiceToPurchaseOrder } from "@/lib/warehouse-actions";
import type { InvoiceFields } from "@/lib/invoice-extraction";
export async function attachPreparedInvoice(orderId:string,file:File,invoiceFields:InvoiceFields):Promise<boolean> {
  const response=await fetch("/api/invoices/upload-url",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({purchaseOrderId:orderId,contentType:file.type,sizeBytes:file.size})});
  const data=await response.json().catch(()=>null);
  if(!response.ok || !data?.uploadUrl || !data.objectKey) return false;
  const upload=await fetch(data.uploadUrl,{method:"PUT",headers:{"Content-Type":file.type},body:file});
  if(!upload.ok) return false;
  const result=await attachInvoiceToPurchaseOrder(orderId,{objectKey:data.objectKey,contentType:file.type,sizeBytes:file.size,invoiceFields});
  return result.success;
}
