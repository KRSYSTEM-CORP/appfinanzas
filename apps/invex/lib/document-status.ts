export function documentStatusTone(status: string): string {
  if (status === "CONFIRMED") return "bg-green/10 text-green";
  if (status === "CANCELLED") return "bg-red/10 text-red";
  return "bg-amber/10 text-amber";
}
