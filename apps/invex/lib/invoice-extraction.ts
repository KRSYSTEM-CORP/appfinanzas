export type InvoiceFields = {
  supplierName: string; supplierTaxId: string; supplierTaxAddress: string;
  invoiceDate: string; invoiceReference: string; controlNumber: string;
  descriptions: string[]; quantities: string[];
};

function isoDate(raw: string): string {
  const iso = raw.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0];
  const parts = raw.match(/\b(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})\b/);
  const value = iso ?? (parts ? `${parts[3]}-${parts[2].padStart(2, "0")}-${parts[1].padStart(2, "0")}` : "");
  const date = new Date(value + "T00:00:00Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : "";
}

const quantityPattern = /^\d+(?:[.,]\d{1,3})?$/;
const normalizeQuantity = (value: string) => quantityPattern.test(value) && Number(value.replace(",", ".")) > 0
  ? value.replace(",", ".") : "";
const footer = /^(?:sub\s*total|total|iva|impuesto|descuento|base imponible|neto|monto|observaciones|forma de pago|pagos?|retenci[oó]n)\b/i;

export function parseInvoiceText(text: string): InvoiceFields {
  const lines = text.split(/\r?\n/).map(line => line.trim().replace(/\s+/g, " ")).filter(Boolean);
  // OCR frequently omits the colon or puts the value on the next line.
  function field(label: string, valuePattern?: RegExp, source = lines): string {
    const pattern = new RegExp(`^(?:${label})(?=\\s|[:#=.-]|$)\\s*[:#=.-]?\\s*(.*)$`, "i");
    for (let i = 0; i < source.length; i++) {
      const match = source[i].match(pattern);
      if (!match) continue;
      const value = match[1] || source[i + 1] || "";
      if (valuePattern) {
        const found = value.match(valuePattern)?.[0];
        if (found) return found;
      } else if (value && !footer.test(value) && !/^(?:RIF|NIT|fecha|factura|control)\b/i.test(value)) {
        return value.slice(0, 160);
      }
    }
    return "";
  }
  // Keep the recipient's fiscal details out of the supplier header.
  const recipient = lines.findIndex(line => /^(?:datos\s+del?\s+)?(?:cliente|receptor|comprador|destinatario)(?:\s*[:#.-]|\s*$)/i.test(line));
  const supplierLines = recipient >= 0 ? lines.slice(0, recipient) : lines;
  const taxIdPattern = /\b[JVGEPC][ \t.-]*\d{7,9}[ \t.-]*\d\b/i;
  const taxMatch = supplierLines.join("\n").match(taxIdPattern)?.[0] ?? "";
  const digits = taxMatch.replace(/\D/g, "");
  const supplierTaxId = taxMatch && digits.length >= 8 ? `${taxMatch[0].toUpperCase()}-${digits.slice(0, -1)}-${digits.slice(-1)}` : "";
  let supplierName = field("nombre del proveedor|raz[oó]n social|nombre o raz[oó]n social|nombre comercial|proveedor|emisor|contribuyente", undefined, supplierLines);
  if (!supplierName && taxMatch) {
    const index = lines.findIndex(line => line.includes(taxMatch));
    const previous = lines[index - 1] ?? "";
    // Only infer a header name with a recognizable legal suffix.
    const legalName = /\b(?:C\.?\s*A\.?|S\.?\s*A\.?|S\.?R\.?L\.?)$/i.test(previous);
    const headerName = previous.length >= 4 && previous.length <= 160 && /^[\p{L}\d .&'-]+$/u.test(previous) &&
      /[\p{L}]{3,}/u.test(previous) && !/\b(?:factura|electr[oó]nica|cliente|fecha|control|tel[eé]fono|direcci[oó]n|rif|nit|c[oó]digo)\b/i.test(previous);
    if ((legalName || headerName) && !footer.test(previous)) supplierName = previous.slice(0, 160);
  }
  const supplierTaxAddress = field("domicilio fiscal|direcci[oó]n fiscal|direcci[oó]n del proveedor", undefined, supplierLines).slice(0, 300);
  const invoiceReference = field("n(?:[úu]mero|[°ºo.]*)\\s*(?:de\\s*)?factura|factura\\s*(?:n[°ºo.]*)?|factura", /\b(?=[a-z0-9-]*\d)[a-z0-9][a-z0-9-]{0,99}\b/i).slice(0, 100);
  const controlNumber = field("n(?:[úu]mero|[°ºo.]*)\\s*(?:de\\s*)?control|control", /\b(?=[a-z0-9-]*\d)[a-z0-9][a-z0-9-]{0,99}\b/i).slice(0, 100);
  const invoiceDate = isoDate(field("fecha(?:\\s+de\\s+(?:emisi[oó]n|factura))?|emisi[oó]n", /\b(?:\d{1,2}[\/-]\d{1,2}[\/-]\d{4}|\d{4}-\d{2}-\d{2})\b/));
  const start = lines.findIndex(line => /\b(descripci[oó]n|producto|art[ií]culo|detalle)\b/i.test(line) &&
    (/\b(cant(?:idad)?|qty|unidades|precio|importe|monto)\b/i.test(line) || /^(?:descripci[oó]n|producto|art[ií]culo|detalle)\s*[:|]?$/i.test(line)));
  const descriptions: string[] = [], quantities: string[] = [];
  if (start >= 0) {
    const header = lines[start];
    const headerCells = header.split(/\s*\|\s*/);
    const descriptionColumn = headerCells.findIndex(cell => /\b(?:descripci[oó]n|producto|art[ií]culo|detalle)\b/i.test(cell));
    const quantityColumn = headerCells.findIndex(cell => /\b(?:cant(?:idad)?|qty|unidades)\b/i.test(cell));
    const qtyFirst = /\b(?:cant(?:idad)?|qty|unidades)\b/i.test(header) &&
      header.search(/\b(?:cant(?:idad)?|qty|unidades)\b/i) < header.search(/\b(?:descripci[oó]n|producto|art[ií]culo|detalle)\b/i);
    for (const line of lines.slice(start + 1)) {
      if (footer.test(line)) break;
      if (/^(?:c[oó]digo|sku|cantidad|descripci[oó]n|precio unitario)\s*[:|]?$/i.test(line)) continue;
      const cells = line.split(/\s*\|\s*/);
      let description = "", quantity = "";
      if (headerCells.length > 1 && cells.length === headerCells.length && descriptionColumn >= 0 && quantityColumn >= 0) {
        description = cells[descriptionColumn];
        quantity = normalizeQuantity(cells[quantityColumn]);
      } else if (cells.length >= 2) {
        const first = normalizeQuantity(cells[0]);
        const last = normalizeQuantity(cells[cells.length - 1]);
        if (first) { quantity = first; description = cells.slice(1).join(" "); }
        else if (last) { quantity = last; description = cells.slice(0, -1).join(" "); }
      }
      if (!description && /\b(?:precio|importe|monto)\b/i.test(header)) {
        const priced = line.match(/^(.+?)((?:\s+\d+[.,]\d{2}){1,4})\s*$/);
        if (priced) {
          const prefix = priced[1].trim();
          if (qtyFirst) {
            const first = prefix.match(/^(\d+(?:[.,]\d{1,3})?)\s+(.+)$/);
            if (first) { quantity = normalizeQuantity(first[1]); description = first[2]; }
          } else {
            const last = prefix.match(/^(.+?)\s+(\d+(?:[.,]\d{1,3})?)$/);
            if (last) { description = last[1]; quantity = normalizeQuantity(last[2]); }
          }
        }
      }
      if (!description) {
        const first = line.match(/^(\d+(?:[.,]\d{1,3})?)\s+(.+)$/);
        if (first && qtyFirst) {
          quantity = normalizeQuantity(first[1]);
          description = first[2].replace(/(?:\s+\d+[.,]\d{2}){1,4}\s*$/, "");
        } else {
          const last = line.match(/^(.+?)\s+(\d+(?:[.,]\d{1,3})?)$/);
          if (last && !/\b(?:precio|importe|monto)\b/i.test(header)) {
            description = last[1]; quantity = normalizeQuantity(last[2]);
          } else if (/[a-záéíóúñ]/i.test(line) && !/\b(?:precio unitario|cantidad|descripci[oó]n)\b/i.test(line)) {
            description = line;
          }
        }
      }
      description = description.trim();
      if (description.length >= 3 && /[a-záéíóúñ]/i.test(description) && descriptions.length < 100) {
        descriptions.push(description.slice(0, 500)); quantities.push(quantity);
      }
    }
  }
  return { supplierName, supplierTaxId, supplierTaxAddress, invoiceDate, invoiceReference, controlNumber, descriptions, quantities };
}
