import { ConfirmMovement } from "@/components/confirm-movement";

export function ConfirmReceiptButton({ receiptId }: { receiptId: string }) {
  return <ConfirmMovement kind="entrada" id={receiptId} />;
}
