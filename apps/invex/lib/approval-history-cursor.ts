type ApprovalCursor = { at: string; id: string };

export function encodeApprovalCursor(at: Date, id: string): string {
  return Buffer.from(JSON.stringify({ at: at.toISOString(), id } satisfies ApprovalCursor)).toString("base64url");
}

export function decodeApprovalCursor(value: string | undefined): { at: Date; id: string } | null {
  if (!value || value.length > 350 || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Partial<ApprovalCursor>;
    if (typeof parsed.at !== "string" || typeof parsed.id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(parsed.id)) return null;
    const at = new Date(parsed.at);
    if (!Number.isFinite(at.getTime()) || at.toISOString() !== parsed.at) return null;
    return { at, id: parsed.id };
  } catch {
    return null;
  }
}
