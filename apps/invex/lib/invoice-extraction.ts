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

// Recognize table columns independently of punctuation and common abbreviations.
const tableEnd = /^(?:tipo\s+de\s+cambio|fecha\s+(?:de\s+)?(?:tasa|vencimiento)|tasa(?:\s+de\s+cambio)?|comentarios?|observaciones?|notas?|recepci[oó]n(?:\s+de\s+producto)?|condiciones|forma\s+de\s+pago|pagos?|sub\s*total|total|iva|impuestos?|descuentos?|base\s+imponible|neto|monto|retenci[oó]n|moneda|p[aá]gina|firma|recibido|elaborado|proveedor|cliente|rif|nit|fecha|datos\s+(?:fiscales|del?\s+))\b/i;
type Column = "description" | "quantity" | "code" | "unit" | "money";
const fold = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const columnToken = /\b(?:descripcion(?:\s+(?:de(?:l)?\s+)?(?:productos?|articulos?))?|productos?|articulos?|detalle|cantidad|cant\.?|qty|unidades|codigo|cod\.?|sku|referencia|u\s*\/\s*m|u\.m\.?|unidad(?:\s+de\s+medida)?|medida|precio(?:\s+unit(?:ario)?\.?)?|p[.\s]*unit(?:ario)?\.?|p[.\s]*u\.?|importe|monto|subtotal|total|iva|descuento)\b\.?/g;
function columnKind(token: string): Column {
  if (/^(?:descripcion|producto|articulo|detalle)/.test(token)) return "description";
  if (/^(?:cantidad|cant|qty|unidades)/.test(token)) return "quantity";
  if (/^(?:codigo|cod|sku|referencia)/.test(token)) return "code";
  if (/^(?:u\/m|u\.m|unidad|medida)/.test(token)) return "unit";
  return "money";
}
function headerColumns(line: string): Column[] | null {
  if (line.length > 200) return null;
  const normalized = fold(line);
  const matches = [...normalized.matchAll(new RegExp(columnToken.source, "g"))];
  if (!matches.length) return null;
  const columns = matches.map(match => columnKind(match[0]));
  const residue = normalized.replace(columnToken, "").replace(/[\s|:.,/()%-]/g, "");
  if (!residue) return columns;
  // On a photographed table OCR sometimes misses both first headings but
  // correctly reads Cant./Precio/Total. Infer the two preceding columns only
  // when their labels are short words and all three trailing headings agree.
  if (columns[0] === "quantity" && columns[1] === "money" && columns[2] === "money") {
    const prefix = normalized.slice(0, matches[0].index).trim().replace(/\|/g, " ").trim().split(/\s+/);
    const suffix = normalized.slice((matches[2].index ?? 0) + matches[2][0].length).replace(/[\s|:.,/()%-]/g, "");
    if (prefix.length === 2 && prefix.every(word => /^[a-z]{2,16}$/.test(word)) &&
        (!suffix || /^[a-z]$/.test(suffix))) return ["code", "description", ...columns.slice(0, 3)];
  }
  // A photographed header can contain an unreadable code label or a border
  // mistaken for a letter. Accept this only with three distinct known columns.
  if (!columns.includes("description") || !columns.includes("quantity") ||
      !columns.includes("money") || !/^[a-z]{1,12}$/.test(residue)) return null;
  const prefix = normalized.slice(0, matches[0].index).replace(/[\s|:.,/()%-]/g, "");
  if (prefix && !columns.includes("code") && columns[0] === "description") columns.unshift("code");
  return columns;
}
function validDescription(value: string): boolean {
  return value.length >= 3 && /[\p{L}]{2,}/u.test(value) && !tableEnd.test(value);
}
function parseProductRows(lines: string[]): Pick<InvoiceFields, "descriptions" | "quantities"> {
  const descriptions: string[] = [], quantities: string[] = [];
  let columns: Column[] | null = null;
  let pending: string[] = [];
  function remember(line: string) {
    if (!line.includes(":") && !line.includes("|") && validDescription(line) &&
        !/^\d/.test(line) && !/\d[.,]\d{2}\b/.test(line) && line.length <= 160 && pending.length < 2) pending.push(line);
    else pending = [];
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const candidate = headerColumns(line);
    if (candidate) {
      // OCR may place column labels on separate consecutive lines.
      const combined = [...candidate];
      let end = i;
      while (end + 1 < lines.length && end - i < 7) {
        const next = headerColumns(lines[end + 1]);
        if (!next) break;
        combined.push(...next); end++;
      }
      if (combined.includes("description")) {
        columns = combined; pending = []; i = end; continue;
      }
    }
    if (!columns) continue;
    if (tableEnd.test(line)) { columns = null; pending = []; continue; }
    const cells = line.split(/\s*\|\s*/);
    let description = "", quantity = "";
    if (cells.length === columns.length && cells.length > 1 &&
        columns.includes("description") && columns.includes("quantity")) {
      description = cells[columns.indexOf("description")];
      quantity = normalizeQuantity(cells[columns.indexOf("quantity")]);
    } else if (cells.length === 2 && !columns.includes("money") &&
               !columns.includes("code") && !columns.includes("unit")) {
      // Some invoices have only a description heading and pipe-delimited rows.
      const first = normalizeQuantity(cells[0]), last = normalizeQuantity(cells[1]);
      if (first) { quantity = first; description = cells[1]; }
      else if (last) { quantity = last; description = cells[0]; }
    } else if (cells.length === 1 && columns.includes("quantity")) {
      let row = line;
      const moneyCount = columns.filter(c => c === "money").length;
      if (moneyCount) {
        const prices = row.match(new RegExp("(?:\\s+\\d+(?:[.,]\\d{3})*[.,]\\d{2}){" + moneyCount + "}$"));
        if (prices) row = row.slice(0, -prices[0].length).trim();
        else { remember(line); continue; }
      }
      // Remove an identifiable leading SKU only when the header declares a code.
      if (columns[0] === "code") {
        const code = row.match(/^([a-z0-9._/-]*\d[a-z0-9._/-]*)\s+(.+)$/i);
        if (!code) { pending = []; continue; }
        row = code[2];
      }
      // Unit labels are often next to the quantity, e.g. UND or KG.
      if (columns.includes("unit")) row = row.replace(/\s+(?:und(?:s)?|unid(?:ades)?|u|kg|lt|mts?|caja|pcs)\b\.?(?=\s|$)/i, "");
      const quantityFirst = columns.indexOf("quantity") < columns.indexOf("description");
      const match = quantityFirst
        ? row.match(/^(\d+(?:[.,]\d{1,3})?)\s+(.+)$/)
        : row.match(/^(.+?)\s+(\d+(?:[.,]\d{1,3})?)$/);
      if (match) {
        description = quantityFirst ? match[2] : match[1];
        quantity = normalizeQuantity(quantityFirst ? match[1] : match[2]);
      }
    }
    description = description.trim();
    if (quantity && validDescription(description) && descriptions.length < 100) {
      description = [...pending, description].join(" ").trim();
      descriptions.push(description.slice(0, 500)); quantities.push(quantity); pending = [];
    } else {
      // Preserve at most two immediately preceding description continuations.
      // Never turn unquantified text into a product on its own.
      remember(line);
    }
  }
  return { descriptions, quantities };
}

export function parseInvoiceText(text: string, layoutText?: string): InvoiceFields {
  const rawLines = text.split(/\r?\n/).map(line => line.trim().replace(/\s+/g, " ")).filter(Boolean);
  const layoutRows = (layoutText ?? "").split(/\r?\n/).map(line => line.split(/\s*\|\s*/).map(cell => cell.trim()));
  const metadataLabel = /^(?:proveedor|emisor|raz[oó]n social|nombre (?:del proveedor|comercial)|rif|nit|fecha(?: (?:de )?(?:emisi[oó]n|factura))?|n[úu]mero (?:de )?(?:factura|control)|n[°ºo.]\s*(?:de\s*)?(?:factura|control)|direcci[oó]n fiscal|domicilio fiscal)\s*[:#=.-]?\s*$/i;
  const layoutMetadata = layoutRows.flatMap((cells, index) => cells.map((cell, column) => {
    const next = layoutRows[index + 1];
    // Some invoices put all labels on one row and their values below.
    if (cells.length > 1 && cells.every(value => metadataLabel.test(value)) &&
        next?.length === cells.length && metadataLabel.test(cell) &&
        next[column] && !metadataLabel.test(next[column]) && !/^[^:]{1,35}:/.test(next[column])) {
      return cell.replace(/\s*[:#=.-]\s*$/, "") + ": " + next[column];
    }
    return cell;
  })).filter(Boolean);
  const hasMetadata = layoutMetadata.some(line => /^(?:proveedor|emisor|raz[oó]n social|nombre (?:del proveedor|comercial)|rif|nit|fecha|n[úu]mero (?:de )?(?:factura|control)|n[°ºo.]\s*(?:de\s*)?(?:factura|control)|direcci[oó]n fiscal|domicilio fiscal)\b/i.test(line));
  const lines = hasMetadata ? layoutMetadata : rawLines;
  // OCR frequently omits the colon or puts the value on the next line.
  function field(label: string, valuePattern?: RegExp, source = lines): string {
    const pattern = new RegExp(`^(?:${label})(?=\\s|[:#=.-]|$)\\s*[:#=.-]?\\s*(.*)$`, "i");
    for (let i = 0; i < source.length; i++) {
      const match = source[i].match(pattern);
      if (!match) continue;
      const value = match[1] || source[i + 1] || "";
      if (/^(?:RIF|NIT|fecha|factura|control|n[úu]mero|n[°ºo.]|direcci[oó]n|domicilio|proveedor|cliente)\s*[:#=.-]/i.test(value)) continue;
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
  const rawRecipient = rawLines.findIndex(line => /\b(?:cliente|receptor|comprador|destinatario)\s*[:#.-]?/i.test(line));
  const rawSupplierLines = rawRecipient >= 0 ? rawLines.slice(0, rawRecipient) : rawLines;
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
  if (!supplierName) {
    const taxIndex = rawSupplierLines.findIndex(line => taxIdPattern.test(line));
    const legalName = /\b(?:C\.?\s*A\.?|S\.?\s*A\.?|S\.?\s*R\.?\s*L\.?)$/i;
    if (taxIndex >= 0) {
      const nearby = [rawSupplierLines[taxIndex + 1], rawSupplierLines[taxIndex - 1]];
      supplierName = nearby.find(line => line && line.length <= 160 && legalName.test(line) &&
        /^[\p{L}\d ,. &'-]+$/u.test(line) && !/\b(?:cliente|factura|rif|nit|control)\b/i.test(line)) ?? "";
    }
  }
  let supplierTaxAddress = field("domicilio fiscal|direcci[oó]n fiscal|direcci[oó]n del proveedor", undefined, supplierLines).slice(0, 300);
  if (supplierTaxAddress.length < 5 || !/[\p{L}]{3,}/u.test(supplierTaxAddress)) supplierTaxAddress = "";
  // Fiscal addresses often wrap over two printed lines beneath the issuer's heading.
  const streetIndex = rawSupplierLines.findIndex(line => /\b(?:avenida|av\.|calle|urbanizaci[oó]n|sector)\s+/i.test(line));
  if (streetIndex >= 0) {
    const street = rawSupplierLines[streetIndex].match(/\b(?:avenida|av\.|calle|urbanizaci[oó]n|sector)\s+[^|]+/i)?.[0] ?? "";
    const parts = [street.split(/\s+(?:n[°ºo.]?\s+de\s+control|rif\b|nit\b|fecha\b|tel[eé]fono\b)/i)[0].trim()];
    for (const rawNext of rawSupplierLines.slice(streetIndex + 1, streetIndex + 3)) {
      // A control label in the adjacent column may share this OCR line.
      const next = rawNext.split(/\s+(?:n[°ºo.]?\s*)?(?:de\s+)?control\b/i)[0]
        .replace(/\s+\S{1,3}[”"°º]$/, "").trim();
      if (next.length > 180 || /@|\b(?:rif|nit|tel[eé]fono|control|factura|cliente|fecha|correo)\b|\d{4}[-.]\d{2}/i.test(next)) break;
      const locality = next.match(/\b(?:urb\.|urbanizaci[oó]n|zona\s+postal|municipio|estado)\s*/i);
      if (!locality && (next.match(/,/g)?.length ?? 0) < 2) break;
      parts.push((locality ? next.slice(locality.index) : next).replace(/^[^\p{L}\d]+/u, "").trim());
    }
    const address = parts.join(" ").trim();
    if (address.length >= 8 && address.length <= 300 && address.length > supplierTaxAddress.length) supplierTaxAddress = address;
  }

  let invoiceReference = field("n(?:[úu]mero|[°ºo.]*)\\s*(?:de\\s*)?factura|factura(?:\\s+(?:cr[eé]dito|contado))?\\s*(?:n[°ºo.]*)?", /\b(?=[a-z0-9-]*\d)[a-z0-9][a-z0-9-]{0,99}\b/i).slice(0, 100);
  if (!invoiceReference) {
    // OCR can put the document title, its type and the number on three lines.
    for (let i = 0; i < rawLines.length; i++) {
      if (!/\bfactura\s*$/i.test(rawLines[i])) continue;
      let j = i + 1;
      if (/^(?:cr[eé]dito|contado)$/i.test(rawLines[j] ?? "")) j++;
      const number = rawLines[j]?.match(/^[^\p{L}\d]?\s*(\d{4,20})\s*$/u)?.[1];
      if (number) { invoiceReference = number; break; }
    }
  }
  if (!invoiceReference) {
    // A heading on the right can be split vertically from its number by OCR.
    for (let i = 0; i < layoutRows.length - 1; i++) {
      const row = layoutRows[i], last = row.at(-1) ?? "";
      if (!/^factura(?:\s+(?:cr[eé]dito|contado))?\s*#?$/i.test(last)) continue;
      for (const next of layoutRows.slice(i + 1, i + 4)) {
        const cell = next.at(-1) ?? "";
        if (/^(?:cr[eé]dito|contado|#|n[°ºo.])$/i.test(cell)) continue;
        const number = cell.match(/^#?\s*([a-z0-9-]*\d[a-z0-9-]{2,99})$/i)?.[1];
        if (number) { invoiceReference = number; break; }
      }
      if (invoiceReference) break;
    }
  }
  let controlNumber = field("n(?:[úu]mero|[°ºo.]*)\\s*(?:de\\s*)?control|control", /\b(?=[a-z0-9-]*\d)[a-z0-9][a-z0-9-]{0,99}\b/i).slice(0, 100);
  if (!controlNumber) {
    for (let i = 0; i < rawLines.length; i++) {
      const label = rawLines[i].match(/\bcontrol\b(.*)$/i);
      if (!label) continue;
      const value = [label[1], rawLines[i + 1] ?? ""].join(" ").match(/\b\d{2}\s*-\s*\d{7}\b/)?.[0];
      if (value) { controlNumber = value.replace(/\s/g, ""); break; }
    }
  }
  const dateLines = lines.filter(line => !/^fecha\s+(?:de\s+)?(?:tasa|vencimiento|pago)\b/i.test(line));
  const invoiceDate = isoDate(field("fecha(?:\\s+de\\s+(?:emisi[oó]n|factura))?|emisi[oó]n", /\b(?:\d{1,2}[\/-]\d{1,2}[\/-]\d{4}|\d{4}-\d{2}-\d{2})\b/, dateLines));
  const layoutLines = layoutText?.split(/\r?\n/).map(line => line.trim().replace(/\s+/g, " ")).filter(Boolean);
  const positioned = layoutLines ? parseProductRows(layoutLines) : null;
  const { descriptions, quantities } = positioned?.descriptions.length ? positioned : parseProductRows(rawLines);
  return { supplierName, supplierTaxId, supplierTaxAddress, invoiceDate, invoiceReference, controlNumber, descriptions, quantities };
}
