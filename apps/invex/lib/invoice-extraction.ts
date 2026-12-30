export type InvoiceFields = { supplierName:string; invoiceDate:string; invoiceReference:string; controlNumber:string; descriptions:string[]; quantities:string[] };
function isoDate(raw:string):string {
  const m=raw.match(/\b(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})\b/);
  if (!m) return raw.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0] ?? "";
  const value=m[3]+"-"+m[2].padStart(2,"0")+"-"+m[1].padStart(2,"0");
  const d=new Date(value+"T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0,10)===value ? value : "";
}
export function parseInvoiceText(text:string):InvoiceFields {
  const lines=text.split(/\r?\n/).map(s=>s.trim().replace(/\s+/g," ")).filter(Boolean);
  function field(pattern:RegExp) {
    for(let i=0;i<lines.length;i++) {
      const match=lines[i].match(pattern);
      if(match) return (match[1] || lines[i+1] || "").trim().slice(0,160);
    }
    return "";
  }
  const supplierName=field(/^(?:proveedor|raz[oó]n social|nombre o raz[oó]n social|emisor)\s*[:#-]\s*(.*)$/i);
  const invoiceReference=field(/^(?:n(?:[úu]mero|[°ºo.]*)\s*(?:de\s*)?factura|factura\s*(?:n[°ºo.]*)?)\s*[:#-]\s*(.*)$/i).slice(0,100);
  const controlNumber=field(/^(?:n(?:[úu]mero|[°ºo.]*)\s*(?:de\s*)?control|control)\s*[:#-]\s*(.*)$/i).slice(0,100);
  const invoiceDate=isoDate(field(/^(?:fecha(?:\s+de\s+emisi[oó]n|\s+de\s+factura)?)\s*[:#-]\s*(.*)$/i));
  const start=lines.findIndex(s=>/\b(descripci[oó]n|producto|art[ií]culo)\b/i.test(s));
  const descriptions:string[]=[], quantities:string[]=[];
  if(start>=0) for(const line of lines.slice(start+1)) {
    if(/^(?:sub\s*total|total|iva|impuesto|descuento|base imponible|neto|monto|observaciones)\b/i.test(line)) break;
    const separated=line.match(/^(.+?)\s*\|\s*(\d+(?:[.,]\d{1,3})?)$/);
    const cleaned=(separated?.[1] ?? line).replace(/^\d+\s+/,"").replace(/\s+\d+[\d.,]*\s*$/,"").trim();
    if(cleaned.length>=3 && /[a-záéíóúñ]/i.test(cleaned) && descriptions.length<100) {descriptions.push(cleaned.slice(0,500));quantities.push(separated?.[2].replace(",",".") ?? "");}
  }
  return {supplierName,invoiceDate,invoiceReference,controlNumber,descriptions,quantities};
}
