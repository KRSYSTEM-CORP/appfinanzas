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

// A product row needs a quantity and a recognized table header. Administrative
// sections end the table so their text can never become inventory lines.
const descriptionLabel = /\b(?:descripci[oó]n|producto|art[ií]culo|detalle)\b/i;
const quantityLabel = /\b(?:cantidad|cant\.?|qty|unidades)\b/i;
const moneyLabel = /\b(?:precio(?:\s+unitario)?|importe|monto|subtotal|total|p\.u\.)\b/i;
const tableEnd = /^(?:tipo\s+de\s+cambio|fecha\s+de\s+tasa|tasa(?:\s+de\s+cambio)?|comentarios?|observaciones?|notas?|recepci[oó]n(?:\s+de\s+producto)?|condiciones|forma\s+de\s+pago|pagos?|sub\s*total|total|iva|impuestos?|descuentos?|base\s+imponible|neto|monto|retenci[oó]n|moneda|p[aá]gina|firma|recibido|elaborado|proveedor|cliente|rif|nit|fecha|datos\s+(?:fiscales|del?\s+))\b/i;
const knownHeader = /\b(?:descripci[oó]n|producto|art[ií]culo|detalle|cantidad|cant\.?|qty|unidades|c[oó]digo|sku|unidad(?:\s+de\s+medida)?|medida|precio(?:\s+unitario)?|importe|monto|subtotal|total|iva|descuento|p\.u\.)\b/gi;

function isProductHeader(line: string): boolean {
  if (line.length > 180 || !descriptionLabel.test(line)) return false;
  // Reject sentences and labels such as "Descripción de la factura".
  return !line.replace(knownHeader, "").replace(/[\s|:.,/()%-]/g, "");
}

function parseProductRows(lines: string[]): Pick<InvoiceFields, "descriptions" | "quantities"> {
  const descriptions: string[] = [], quantities: string[] = [];
  let header = "";
  for (const line of lines) {
    if (isProductHeader(line)) { header = line; continue; }
    if (!header) continue;
    if (tableEnd.test(line)) { header = ""; continue; }
    const separatedHeader = header.split(/\s*\|\s*/);
    const headerCells = separatedHeader.length > 1 ? separatedHeader
      : [...header.matchAll(new RegExp(knownHeader.source, "gi"))].map(match => match[0]);
    const cells = line.split(/\s*\|\s*/);
    const descriptionColumn = headerCells.findIndex(cell => descriptionLabel.test(cell));
    const quantityColumn = headerCells.findIndex(cell => quantityLabel.test(cell));
    let description = "", quantity = "";
    if (headerCells.length > 1 && cells.length === headerCells.length &&
        descriptionColumn >= 0 && quantityColumn >= 0) {
      description = cells[descriptionColumn];
      quantity = normalizeQuantity(cells[quantityColumn]);
    } else if (cells.length === 2 && !moneyLabel.test(header)) {
      const first = normalizeQuantity(cells[0]), last = normalizeQuantity(cells[1]);
      if (first) { quantity = first; description = cells[1]; }
      else if (last) { quantity = last; description = cells[0]; }
    } else if (cells.length === 1 && quantityLabel.test(header)) {
      let row = line;
      const monetaryColumns = [...header.matchAll(new RegExp(moneyLabel.source, "gi"))].length;
      if (monetaryColumns) {
        // Remove only the number of prices declared by the header.
        const prices = row.match(new RegExp("(?:\\s+\\d+(?:[.,]\\d{3})*[.,]\\d{2}){" + monetaryColumns + "}$"));
        if (!prices) continue;
        row = row.slice(0, -prices[0].length).trim();
      }
      const quantityFirst = quantityLabel.test(header) &&
        header.search(quantityLabel) < header.search(descriptionLabel);
      const match = quantityFirst
        ? row.match(/^(\d+(?:[.,]\d{1,3})?)\s+(.+)$/)
        : row.match(/^(.+?)\s+(\d+(?:[.,]\d{1,3})?)$/);
      if (match) {
        description = quantityFirst ? match[2] : match[1];
        quantity = normalizeQuantity(quantityFirst ? match[1] : match[2]);
      }
    }
    description = description.trim();
    if (quantity && description.length >= 3 && /[\p{L}]{2,}/u.test(description) &&
        !tableEnd.test(description) && descriptions.length < 100) {
      descriptions.push(description.slice(0, 500)); quantities.push(quantity);
    }
  }
  return { descriptions, quantities };
}

export function parseInvoiceText(text: string, layoutText?: string): InvoiceFields {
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
  const dateLines = lines.filter(line => !/^fecha\s+(?:de\s+)?(?:tasa|vencimiento|pago)\b/i.test(line));
  const invoiceDate = isoDate(field("fecha(?:\\s+de\\s+(?:emisi[oó]n|factura))?|emisi[oó]n", /\b(?:\d{1,2}[\/-]\d{1,2}[\/-]\d{4}|\d{4}-\d{2}-\d{2})\b/, dateLines));
  const layoutLines = layoutText?.split(/\r?\n/).map(line => line.trim().replace(/\s+/g, " ")).filter(Boolean);
  const positioned = layoutLines ? parseProductRows(layoutLines) : null;
  const { descriptions, quantities } = positioned?.descriptions.length ? positioned : parseProductRows(lines);
  return { supplierName, supplierTaxId, supplierTaxAddress, invoiceDate, invoiceReference, controlNumber, descriptions, quantities };
}
