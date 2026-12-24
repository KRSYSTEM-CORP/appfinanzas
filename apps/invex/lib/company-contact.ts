export const COMPANY_CONTACT_FIELDS = [
  { key: "fiscalLegalName", label: "Razón social", max: 120 },
  { key: "fiscalRif", label: "RIF o identificación fiscal", max: 40 },
  { key: "fiscalAddress", label: "Dirección fiscal", max: 300 },
  { key: "fiscalPhone", label: "Teléfono de la empresa", max: 40 },
  { key: "businessCountry", label: "País", max: 80 },
  { key: "businessWhatsapp", label: "WhatsApp", max: 40 },
  { key: "businessInstagram", label: "Instagram", max: 120 },
  { key: "ownerPhone", label: "Teléfono del contacto", max: 40 },
] as const;

export type CompanyContactKey = (typeof COMPANY_CONTACT_FIELDS)[number]["key"];
export type CompanyContactFields = Record<CompanyContactKey, string | null>;

export function parseCompanyContact(form: FormData): CompanyContactFields | null {
  const result = {} as CompanyContactFields;
  for (const field of COMPANY_CONTACT_FIELDS) {
    const input = form.get(field.key);
    if (input !== null && typeof input !== "string") return null;
    const value = (input ?? "").trim();
    if (value.length > field.max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) return null;
    result[field.key] = value || null;
  }
  return result;
}

export function validContactEmail(value: string): boolean {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
