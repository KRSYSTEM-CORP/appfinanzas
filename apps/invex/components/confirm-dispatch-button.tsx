import { ConfirmMovement } from "@/components/confirm-movement";

export function ConfirmDispatchButton({ dispatchId }: { dispatchId: string }) {
  return <ConfirmMovement kind="salida" id={dispatchId} />;
}
