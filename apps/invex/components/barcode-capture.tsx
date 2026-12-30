"use client";

import { useEffect, useId, useRef, useState } from "react";
import { BrowserMultiFormatReader, type IScannerControls } from "@zxing/browser";
import { BarcodeFormat } from "@zxing/library";
import { cameraGate } from "@/lib/scan-queue";
import { Camera, Keyboard, LoaderCircle, ScanLine, X } from "lucide-react";

export type BarcodeScanSource = "CAMERA" | "SCANNER";

export type BarcodeCaptureProps = {
  onScan: (code: string, source: BarcodeScanSource) => void | boolean;
  queueSize?: number;
  onPartial?: (hasText: boolean) => void;
  label?: string;
  compact?: boolean;
  autoFocus?: boolean;
  startWithCamera?: boolean;
  cameraCloseLabel?: string;
  disabled?: boolean;
};

type CameraState = "idle" | "requesting" | "ready" | "denied" | "error";

function cameraFailureMessage(error: unknown): { state: "denied" | "error"; message: string } {
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
    return { state: "denied", message: "El permiso de cámara está bloqueado. Actívalo en los permisos del navegador y vuelve a intentar." };
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError") {
    return { state: "error", message: "No se encontró una cámara disponible en este dispositivo." };
  }
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") {
    return { state: "error", message: "La cámara está ocupada por otra aplicación. Ciérrala y vuelve a intentar." };
  }
  if (error instanceof Error && error.message === "INVEX_INSECURE_CONTEXT") {
    return { state: "error", message: "El acceso a la cámara necesita HTTPS o localhost." };
  }
  if (error instanceof Error && error.message === "CAMERA_API_UNAVAILABLE") {
    return { state: "error", message: "Este navegador no ofrece acceso a la cámara. Puedes usar el lector físico." };
  }
  return { state: "error", message: "No se pudo iniciar la cámara. Revisa el permiso del navegador o usa el lector físico." };
}

/** Captura un código con la cámara o con un lector físico que envía Enter. */
export function BarcodeCapture({
  onScan,
  queueSize, onPartial,
  label = "Escanea el código de barras",
  compact = false,
  autoFocus = true,
  startWithCamera = false,
  cameraCloseLabel = "Cerrar cámara",
  disabled = false,
}: BarcodeCaptureProps) {
  const batch = queueSize !== undefined;
  const [repeat, setRepeat] = useState(false);
  const [lastCamera, setLastCamera] = useState("");
  const [value, setValue] = useState("");
  const [cameraOpen, setCameraOpen] = useState(startWithCamera);
  const [cameraState, setCameraState] = useState<CameraState>(startWithCamera ? "requesting" : "idle");
  const [cameraError, setCameraError] = useState("");
  const [cameraAttempt, setCameraAttempt] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const inputId = useId();
  const cameraTitleId = useId();
  const callbackRef = useRef(onScan);
  const controlsRef = useRef<IScannerControls | null>(null);
  const handledScanRef = useRef(false);

  useEffect(() => {
    callbackRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    if (!autoFocus || disabled) return;
    if (!window.matchMedia("(pointer: coarse)").matches) inputRef.current?.focus();
  }, [autoFocus, disabled]);

  useEffect(() => {
    if (!batch || disabled) return;
    function show() {
      if (!document.querySelector("dialog[open]")) openCamera();
    }
    function focus() { inputRef.current?.focus({ preventScroll: true }); }
    function refocus() {
      if (!window.matchMedia("(pointer: coarse)").matches) focus();
    }
    function hidden() { if (document.hidden) setCameraOpen(false); }
    function key(event: KeyboardEvent) {
      if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey ||
          document.querySelector("dialog[open]")) return;
      const target = event.target;
      if (event.key === "F2") { event.preventDefault(); focus(); return; }
      if (target instanceof HTMLElement && target.closest("input:not([type=date]), textarea, [contenteditable], [role=dialog]")) return;
      if (event.key.length !== 1 || event.key === " ") return;
      // After pressing a button the first wedge character must not be lost.
      event.preventDefault();
      focus();
      setValue(previous => previous + event.key);
      onPartial?.(true);
    }
    window.addEventListener("invex:open-camera", show);
    window.addEventListener("invex:focus-scanner", refocus);
    window.addEventListener("keydown", key, true);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("invex:open-camera", show);
      window.removeEventListener("invex:focus-scanner", refocus);
      window.removeEventListener("keydown", key, true);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [batch, disabled, onPartial]);

  useEffect(() => {
    if (!cameraOpen) return;
    let cancelled = false;
    let localControls: IScannerControls | null = null;
    const preview = videoRef.current;
    handledScanRef.current = false;
    const acceptFrame = cameraGate();

    async function startCamera() {
      try {
        if (!window.isSecureContext) throw new Error("INVEX_INSECURE_CONTEXT");
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("CAMERA_API_UNAVAILABLE");
        const reader = new BrowserMultiFormatReader();
        reader.possibleFormats = [
          BarcodeFormat.EAN_13,
          BarcodeFormat.EAN_8,
          BarcodeFormat.UPC_A,
          BarcodeFormat.UPC_E,
          BarcodeFormat.CODE_128,
          BarcodeFormat.CODE_39,
          BarcodeFormat.ITF,
        ];
        if (!preview || cancelled) return;

        const controls = await reader.decodeFromConstraints(
          {
            audio: false,
            video: {
              facingMode: { ideal: "environment" },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
          },
          preview,
          (result) => {
            if (cancelled || handledScanRef.current || !result) return;
            const code = result.getText().trim();
            if (!code) return;
            if (batch) {
              const decision = acceptFrame(code);
              if (decision === "wait") return;
              setRepeat(decision === "repeat");
              if (decision === "repeat") { setLastCamera(code); return; }
              if (callbackRef.current(code, "CAMERA") !== false) setLastCamera(code);
              else setCameraOpen(false);
              return;
            }
            handledScanRef.current = true;
            callbackRef.current(code, "CAMERA");
            setCameraOpen(false);
          },
        );
        localControls = controls;
        controlsRef.current = controls;
        if (cancelled) {
          controls.stop();
          return;
        }
        setCameraState("ready");
      } catch (error) {
        if (cancelled) return;
        const failure = cameraFailureMessage(error);
        setCameraState(failure.state);
        setCameraError(failure.message);
      }
    }

    void startCamera();
    return () => {
      cancelled = true;
      localControls?.stop();
      if (controlsRef.current === localControls) controlsRef.current = null;
      const stream = preview?.srcObject;
      if (stream instanceof MediaStream) stream.getTracks().forEach((track) => track.stop());
      if (preview) preview.srcObject = null;
    };
  }, [cameraAttempt, cameraOpen, batch]);

  function submitScanner(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    const code = inputRef.current?.value.trim() ?? value.trim();
    if (!code) return;
    if (callbackRef.current(code, "SCANNER") === false) return;
    onPartial?.(false);
    setValue("");
    inputRef.current?.focus();
  }

  function openCamera() {
    setRepeat(false);
    setLastCamera("");
    setCameraState("requesting");
    setCameraError("");
    setCameraOpen(true);
  }

  function retryCamera() {
    setCameraState("requesting");
    setCameraError("");
    setCameraAttempt((attempt) => attempt + 1);
  }

  const sizeClass = compact ? "p-3" : "p-3.5 sm:p-4";

  return (
    <section className={`rounded-2xl border border-line bg-surface-soft/70 ${sizeClass}`} aria-label="Captura de código de barras">
      <div className="mb-2.5 flex items-center gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand"><ScanLine className="size-4" /></span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold text-ink">{label}</p>
          <p className="mt-0.5 text-[10px] text-ink-muted">Lector USB/Bluetooth o cámara del teléfono</p>
        </div>
      </div>

      <form onSubmit={submitScanner} className="flex gap-2">
        <label className="sr-only" htmlFor={inputId}>Código recibido del lector</label>
        <div className="relative min-w-0 flex-1">
          <Keyboard className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
          <input
            id={inputId}
            ref={inputRef}
            value={value}
            onChange={(event) => { setValue(event.target.value); onPartial?.(!!event.target.value.trim()); }}
            type="text"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            inputMode="text" enterKeyHint="done"
            placeholder="En espera del lector…"
            disabled={disabled}
            className="h-12 w-full rounded-xl border border-line bg-surface pl-10 pr-3 font-mono text-base tracking-wide text-ink outline-none transition placeholder:text-ink-muted focus:border-brand focus:ring-4 focus:ring-brand/10 disabled:opacity-60"
          />
        </div>
        <button type="submit" disabled={disabled || !value.trim()} aria-label="Registrar código" className="inline-flex h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-brand px-3 text-xs font-semibold text-white transition hover:bg-brand-deep disabled:cursor-not-allowed disabled:opacity-50 sm:px-4">
          <ScanLine className="size-4" /><span className="hidden sm:inline">Registrar</span>
        </button>
        <button type="button" onClick={() => openCamera()} disabled={disabled} aria-label="Escanear con cámara" className="grid size-12 shrink-0 place-items-center rounded-xl border border-line bg-surface text-ink-muted transition hover:border-brand/40 hover:bg-brand/5 hover:text-brand disabled:cursor-not-allowed disabled:opacity-50">
          <Camera className="size-4" />
        </button>
      </form>
      <p className="mt-2 px-0.5 text-xs text-ink-muted">Envía el código con Enter.{batch && " F2 devuelve el foco al lector."}</p>

      {cameraOpen && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-ink/70 p-4" role="dialog" aria-modal="true" aria-labelledby={cameraTitleId}>
          <div className="w-full max-w-lg max-h-[94dvh] overflow-y-auto rounded-3xl border border-line bg-surface text-ink shadow-card">
            <div className="flex items-center justify-between border-b border-line px-4 py-3.5 sm:px-5">
              <div className="flex items-center gap-2.5"><span className="grid size-8 place-items-center rounded-xl bg-brand/10 text-brand"><Camera className="size-4" /></span><div><h2 id={cameraTitleId} className="text-sm font-semibold">Escanea el código</h2><p className="mt-0.5 text-[10px] text-ink-muted">Apunta la cámara trasera al código de barras.</p></div></div>
              <button type="button" onClick={() => setCameraOpen(false)} className="grid size-9 place-items-center rounded-xl text-ink-muted hover:bg-surface-soft" aria-label="Cerrar cámara"><X className="size-4" /></button>
            </div>
            <div className="p-3.5 sm:p-4">
              <div className="relative aspect-[4/3] max-h-[44dvh] overflow-hidden rounded-2xl bg-ink">
                <video ref={videoRef} autoPlay muted playsInline className="size-full object-cover" aria-label="Vista previa de la cámara" />
                {cameraState === "requesting" && <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-ink/80 text-white"><LoaderCircle className="size-6 animate-spin" /><p className="text-xs">Solicitando acceso a la cámara…</p></div>}
                {cameraState === "ready" && <span className="absolute left-3 top-3 rounded-full bg-ink/70 px-2.5 py-1 text-[10px] font-medium text-white">Cámara activa</span>}
              </div>
              <p className="mt-3 text-center text-[11px] text-ink-muted">Mantén el código dentro del cuadro y evita reflejos.</p>
              {batch && <div className="mt-3 rounded-xl bg-surface-soft p-3 text-sm">
                <p role="status" className="break-all font-semibold">{queueSize} por revisar{lastCamera && ` · ${lastCamera}`}</p>
                {repeat && <p className="text-sm text-amber">Código ya leído. Confirma si es otra unidad.</p>}
                {lastCamera && <button type="button" className="mt-2 min-h-12 w-full rounded-xl border border-line bg-surface font-semibold"
                  onClick={() => { if (onScan(lastCamera, "CAMERA") === false) setCameraOpen(false); else setRepeat(false); }}>Otra unidad del mismo código</button>}
                <p className="mt-1 text-xs text-ink-muted">Cambia de código o toca «Otra unidad» para repetirlo.</p>
              </div>}
              {cameraError && <div role="alert" className={`mt-3 rounded-xl border px-3 py-2.5 text-xs leading-5 ${cameraState === "denied" ? "border-amber/20 bg-amber/5 text-amber" : "border-red/20 bg-red/5 text-red"}`}><p className="font-semibold">{cameraState === "denied" ? "Permiso de cámara" : "Cámara no disponible"}</p><p className="mt-0.5">{cameraError}</p></div>}
              <div className="mt-4 flex justify-end gap-2">
                {cameraState === "denied" || cameraState === "error" ? <button type="button" onClick={retryCamera} className="h-10 rounded-xl border border-line px-3.5 text-xs font-medium text-ink hover:bg-surface-soft">Reintentar</button> : null}
                <button type="button" onClick={() => setCameraOpen(false)} className="min-h-12 rounded-xl bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-deep">{cameraCloseLabel}</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
