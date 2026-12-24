"use client";

import { useRef, useState, type PointerEvent } from "react";
import { type DispatchSignature, type SignaturePoint } from "@/lib/dispatch-signature";

export function DispatchSignaturePad({ onChange, disabled }: {
  onChange: (value: DispatchSignature) => void; disabled?: boolean;
}) {
  const strokes = useRef<DispatchSignature>([]);
  const active = useRef<number | null>(null);
  const points = useRef(0);
  const [drawing, setDrawing] = useState<DispatchSignature>([]);
  function coordinate(event: PointerEvent<SVGSVGElement>): SignaturePoint {
    const rect = event.currentTarget.getBoundingClientRect();
    const clamp = (n: number) => Math.max(0, Math.min(1000, Math.round(n)));
    return [clamp((event.clientX - rect.left) / rect.width * 1000), clamp((event.clientY - rect.top) / rect.height * 1000)];
  }
  function publish() {
    const next = strokes.current.map((stroke) => [...stroke]);
    setDrawing(next);
    onChange(next.filter((stroke) => stroke.length >= 2));
  }
  function start(event: PointerEvent<SVGSVGElement>) {
    if (disabled || active.current !== null || strokes.current.length >= 32 || points.current >= 1600 || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    active.current = event.pointerId;
    strokes.current.push([coordinate(event)]);
    points.current++;
    publish();
  }
  function move(event: PointerEvent<SVGSVGElement>) {
    if (active.current !== event.pointerId || points.current >= 1600) return;
    const stroke = strokes.current[strokes.current.length - 1];
    const next = coordinate(event);
    const last = stroke[stroke.length - 1];
    if (Math.abs(next[0] - last[0]) + Math.abs(next[1] - last[1]) < 3) return;
    stroke.push(next);
    points.current++;
    publish();
  }
  function end(event: PointerEvent<SVGSVGElement>) {
    if (active.current !== event.pointerId) return;
    active.current = null;
    if (strokes.current.at(-1)?.length === 1) { strokes.current.pop(); points.current--; }
    publish();
  }
  function clear() {
    strokes.current = []; points.current = 0; active.current = null; publish();
  }
  return <div>
    <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" role="img" aria-label="Área para dibujar la firma"
      className="h-44 w-full touch-none rounded-xl border border-line bg-white"
      onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
      <SignatureStrokes strokes={drawing} />
    </svg>
    <button type="button" disabled={disabled || drawing.length === 0} onClick={clear} className="mt-2 text-xs font-semibold text-brand disabled:opacity-50">Limpiar firma</button>
  </div>;
}

export function SignatureStrokes({ strokes }: { strokes: DispatchSignature }) {
  return <>{strokes.map((stroke, index) => <polyline key={index} points={stroke.map(([x, y]) => `${x},${y}`).join(" ")}
    fill="none" stroke="#152b3c" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}</>;
}
