"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Minus, Plus } from "lucide-react";
import { addDispatchScan, addManualReceiptScan, addReceiptScan, getDispatchBalances, recordBarcodeScan } from "@/lib/warehouse-actions";
import type { Reading } from "@/lib/scan-queue";
import type { LotBalance } from "@/lib/dispatch-lots";
import { BarcodeCapture } from "@/components/barcode-capture";
import { useDraftScans } from "@/components/use-draft-scans";

type Location = { id: string; name: string; code: string };
type Mode = "dispatch" | "manual" | "purchase";
type Props = {
  savedIds: string[]; mode: Mode; id: string; actor: string; locations?: Location[]; startWithCamera?: boolean;
  initialCode?: string;
  unknown: (code: string, close: () => void) => React.ReactNode;
};

export function ScanReview({ savedIds, id, actor, mode, initialCode, locations = [], startWithCamera, unknown }: Props) {
  const { ready, queue, warning, enqueue, update, complete, inputChanged } = useDraftScans(id, actor, locations[0]?.id ?? "", savedIds);
  const [manual, setManual] = useState(false);
  const [message, setMessage] = useState("");
  const [suggestion, setSuggestion] = useState(initialCode);
  const current = queue[0];
  const outgoing = mode === "dispatch";
  const scan = (code: string, source: Reading["source"]) => {
    setSuggestion("");
    setMessage("");
    return enqueue(code, source);
  };
  const finish = (detail: string) => {
    complete(current.operationId);
    setMessage(detail);
    window.dispatchEvent(new Event("invex:focus-scanner"));
  };

  return <div className="min-w-0 space-y-3 [overflow-wrap:anywhere]">
    {suggestion && !current && <button type="button" disabled={!ready} onClick={() => scan(suggestion, "SCANNER")} className="w-full rounded-xl border border-brand/20 bg-brand/5 px-4 py-3 text-left text-xs font-semibold text-brand">Consultar código seleccionado · {suggestion}</button>}
    <BarcodeCapture label={outgoing ? "Escanea los productos que van a salir" : "Escanea los productos que llegaron"}
      startWithCamera={startWithCamera} cameraCloseLabel="Revisar lecturas" onScan={scan}
      disabled={!ready} onPartial={inputChanged} queueSize={queue.length} />
    {warning && <p role="alert" className="text-sm font-semibold text-red">{warning}</p>}
    {message && <p role="status" className="rounded-xl bg-green/10 px-4 py-3 text-sm font-medium text-green">{message}</p>}
    {mode === "manual" && !current && <button type="button" onClick={() => setManual(true)} className="min-h-12 rounded-xl border border-line px-4 text-sm font-medium">Producto sin código de barras</button>}
    {manual && unknown("", () => setManual(false))}
    {current && <article className="rounded-2xl border border-line bg-surface p-4 text-ink sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span role="status" className="rounded-full bg-brand/10 px-3 py-1 text-xs font-semibold text-brand">{queue.length} por revisar</span>
        <span className="break-all font-mono text-sm">{current.code}</span>
      </div>
      <ReviewLine onBarcode={scan} key={current.operationId} id={id} mode={mode} row={current} locations={locations}
        change={changes => update(current.operationId, changes)} finish={finish} unknown={unknown} />
      {queue.length > 1 && <p className="mt-3 break-all border-t border-line pt-3 text-sm text-ink-muted">
        Siguiente · {queue[1].code} {queue.length > 2 && ` · y ${queue.length - 2} más`}
      </p>}
    </article>}
  </div>;
}

type Lookup = Awaited<ReturnType<typeof recordBarcodeScan>>;
type LineProps = Pick<Props, "id" | "mode" | "unknown"> & {
  onBarcode: (code: string, source: "SCANNER") => boolean; locations: Location[]; row: Reading; change: (changes: Partial<Reading>) => void; finish: (detail: string) => void;
};
function ReviewLine({ onBarcode, id, mode, unknown, locations, row, change, finish }: LineProps) {
  const { code, source, operationId, packageCount, batchNumber, expirationDate, locationId } = row;
  const outgoing = mode === "dispatch";
  const [result, setResult] = useState<Lookup>();
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const lookup = useRef<{ attempt: number; promise: Promise<Lookup> } | null>(null);
  const productId = result?.ok ? result.product.id : null;
  const [balanceAttempt, setBalanceAttempt] = useState(0);
  const [balanceResult, setBalanceResult] = useState<{
    key: string; result: Awaited<ReturnType<typeof getDispatchBalances>>;
  } | null>(null);
  const balanceKey = JSON.stringify([id, productId, balanceAttempt]);
  useEffect(() => {
    if (!outgoing || !productId) return;
    let active = true;
    getDispatchBalances(id, productId).then(value => {
      if (active) setBalanceResult({ key: balanceKey, result: value });
    }, () => {
      if (active) setBalanceResult({ key: balanceKey, result: { ok: false, error: "No se pudo consultar el saldo. Reintenta." } });
    });
    return () => { active = false; };
  }, [outgoing, productId, id, balanceKey]);

  useEffect(() => {
    let active = true;
    if (lookup.current?.attempt !== attempt) {
      lookup.current = { attempt, promise: recordBarcodeScan({ code, source, context: outgoing ? "DISPATCH" : "RECEIVING" }) };
    }
    lookup.current.promise.then(value => {
      if (active) setResult(value);
    }, () => {
      if (active) setResult({ ok: false, kind: "ERROR", error: "Consulta pendiente. Revisa la conexión y vuelve a intentarlo." });
    });
    return () => { active = false; };
  }, [code, source, outgoing, attempt]);

  const discard = () => finish(`Lectura descartada · ${code}`);
  const cancel = <button type="button" disabled={saving} onClick={discard} className="min-h-12 rounded-xl border border-line px-4 text-sm font-semibold disabled:opacity-50">Descartar lectura</button>;
  if (!result) return <p role="status" className="text-sm">Consultando el código…</p>;
  if (!result.ok) return <>
    <p role="alert" className="text-sm text-red">{result.error}</p>
    <div className="mt-3 flex flex-wrap gap-2">{cancel}
      <button type="button" onClick={() => { setResult(undefined); setAttempt(value => value + 1); }} className="min-h-12 rounded-xl bg-brand px-4 text-sm font-semibold text-white">Reintentar consulta</button>
    </div>
    {result.kind === "UNKNOWN" && unknown(code, discard)}
  </>;

  const product = result.product;
  const factor = product.unitFactor;
  const total = new Intl.NumberFormat("es-VE", { maximumFractionDigits: 3 }).format(Number(packageCount) * factor);
  const balance = balanceResult?.key === balanceKey ? balanceResult.result : null;
  const locationLevels = balance?.ok ? balance.levels.filter(level => level.locationId === locationId) : [];
  const freeMilli = locationLevels.reduce((sum, level) => sum + Math.round(level.available * 1000), 0);
  const requestedMilli = Math.round(Math.round(Number(packageCount) * 1000) * Math.round(factor * 1000) / 1000);
  const canReserve = Boolean(balance?.ok && Number.isFinite(requestedMilli) && requestedMilli > 0 && freeMilli >= requestedMilli);

  async function save() {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError("");
    // Persist the exact payload before the request, including its idempotency key.
    change({ uncertain: true });
    const base = { operationId, code, packageCount };
    try {
      const response = outgoing
        ? await addDispatchScan({ ...base, dispatchId: id, locationId })
        : await (mode === "manual" ? addManualReceiptScan : addReceiptScan)({ ...base, receiptId: id, batchNumber, expirationDate });
      if (!response.ok) {
        setError(response.error);
        change({ uncertain: false });
        return;
      }
      finish(`Agregado al borrador · ${product.name} · ${total} ${product.unit}`);
    } catch {
      setError("No llegó la respuesta. Reintenta la misma lectura para comprobar el guardado.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const locked = saving || row.uncertain;
  return <>
    <h2 className="break-words text-lg font-semibold">{product.name}</h2>
    <p className="mt-1 text-sm text-ink-muted">{factor} {product.unit} por {product.packageLabel}</p>
    <fieldset disabled={locked} className="mt-4 grid min-w-0 gap-3 sm:grid-cols-2">
      <Quantity value={packageCount} set={value => change({ packageCount: value })} label={product.packageLabel} />
      {outgoing ? <label className="min-w-0 text-sm font-medium">Ubicación
        <select value={locationId} onChange={e => change({ locationId: e.target.value })} className="mt-1 block h-12 w-full rounded-xl border border-line bg-surface px-3 text-base">
          {locations.map(loc => <option key={loc.id} value={loc.id}>{loc.name} · {loc.code}</option>)}
        </select>
        {locationId && <span className="mt-1 block break-words text-xs text-ink-muted">
          {locations.find(loc => loc.id === locationId)?.name} · {locations.find(loc => loc.id === locationId)?.code}
        </span>}
      </label> : <div className="grid min-w-0 gap-2 md:grid-cols-2">
        <BatchInput value={batchNumber} edit={value => change({batchNumber:value})} scan={code => onBarcode(code,"SCANNER")} />
        <label className="min-w-0 text-sm font-medium">Vencimiento
          <input type="date" value={expirationDate} onChange={e => change({ expirationDate: e.target.value })} className="mt-1 block h-12 w-full min-w-0 rounded-xl border border-line px-2 text-base" />
        </label>
      </div>}
    </fieldset>
    {outgoing && <section aria-label="Saldo previo en la ubicación" className="mt-4 rounded-xl border border-line bg-surface-soft/50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Saldo en la ubicación</h3>
        <button type="button" disabled={saving} onClick={() => setBalanceAttempt(n => n + 1)} className="min-h-10 rounded-lg border border-line bg-surface px-3 text-xs font-semibold text-brand disabled:opacity-50">Actualizar saldo</button>
      </div>
      {!balance ? <p role="status" className="mt-2 text-sm text-ink-muted">Consultando saldos…</p> :
        !balance.ok ? <p role="alert" className="mt-2 text-sm text-red">{balance.error}</p> :
          <>
            <p className="mb-2 text-xs text-ink-muted">Consulta de las {new Date(balance.checkedAt).toLocaleTimeString("es-VE", { timeZone: "America/Caracas", hour12: false })} · Caracas</p>
            <DispatchLotGuide levels={locationLevels} requestedMilli={requestedMilli} unit={product.unit} />
          </>}
      {row.uncertain && <p className="mt-2 text-xs text-ink-muted">El reintento conserva el identificador de la reserva anterior.</p>}
    </section>}
    <p className="mt-3 text-sm">Total de la lectura <strong className="tabular text-base">{total} {product.unit}</strong></p>
    {row.uncertain && !saving && <p className="mt-2 text-sm text-amber">Guardado pendiente de verificar. Se conservarán la cantidad y el identificador del intento.</p>}
    {error && <p role="alert" className="mt-2 text-sm text-red">{error}</p>}
    <div className="mt-4 flex flex-wrap justify-end gap-2">
      {!row.uncertain && cancel}
      <button type="button" disabled={saving || packageCount.endsWith(".") || !(Number(packageCount) > 0) || (outgoing && (!locationId || (!row.uncertain && !canReserve)))} onClick={save}
        className="inline-flex min-h-12 grow items-center justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-white disabled:opacity-50 sm:grow-0">
        <Check size={18} />{saving ? "Agregando…" : row.uncertain ? "Verificar y reintentar" : outgoing ? "Agregar y reservar" : "Agregar a la entrada"}
      </button>
    </div>
  </>;
}

const formatBalance = (value: number) => new Intl.NumberFormat("es-VE", { maximumFractionDigits: 3 }).format(value);

function suggestedLots(levels: LotBalance[], requestedMilli: number) {
  let remaining = Number.isFinite(requestedMilli) ? Math.max(0, requestedMilli) : 0;
  return levels.map(level => {
    const take = Math.min(remaining, Math.max(0, Math.round(level.available * 1000)));
    remaining -= take;
    return { level, take };
  });
}

function DispatchLotGuide({ levels, requestedMilli, unit }: { levels: LotBalance[]; requestedMilli: number; unit: string }) {
  const sum = (field: "physical" | "blocked" | "reserved" | "available") =>
    levels.reduce((total, level) => total + Math.round(level[field] * 1000), 0) / 1000;
  const free = sum("available");
  const guide = suggestedLots(levels, requestedMilli);
  return <>
    <dl className="mt-2 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
      {([["Físico", "physical"], ["Bloqueado", "blocked"], ["Reservado", "reserved"], ["Libre", "available"]] as const).map(([label, field]) =>
        <div key={field} className="rounded-lg bg-surface p-2">
          <dt className="text-ink-muted">{label}</dt>
          <dd className={`mt-1 font-semibold tabular ${field === "available" ? "text-green" : "text-ink"}`}>{formatBalance(sum(field))} {unit}</dd>
        </div>)}
    </dl>
    {requestedMilli > Math.round(free * 1000) && <p role="status" className="mt-2 text-sm text-amber">El saldo libre no cubre esta cantidad. Ajusta la cantidad o cambia la ubicación.</p>}
    {levels.length > 0 ? <details className="mt-2">
      <summary className="min-h-10 cursor-pointer py-2 text-xs font-semibold text-brand">Guía por lote · vencimiento más próximo primero</summary>
      <ul className="divide-y divide-line">{guide.map(({ level, take }) => {
        return <li key={level.id} className="py-2 text-xs">
          <p className="font-medium">{level.batchNumber ?? "Sin lote"} · {level.expirationDate ?? "Sin vencimiento"}</p>
          <p className="mt-1 text-ink-muted">{level.expired ? "Vencido · bloqueado" : level.blocked > 0 ? "Bloqueado" : `Libre ${formatBalance(level.available)} ${unit}`}{take > 0 && ` · Sugerido ${formatBalance(take / 1000)} ${unit}`}</p>
        </li>;
      })}</ul>
    </details> : <p className="mt-2 text-xs text-ink-muted">Sin saldos en esta ubicación.</p>}
    <p className="mt-2 text-xs text-ink-muted">La reserva se valida al agregar la línea.</p>
  </>;
}

// A keyboard wedge is indistinguishable from a fast typist. Never give it an
// editable numeric field. Use an explicit keypad, also usable with Tab and Space.
function Quantity({ value, set, label }: { value: string; set: (value: string) => void; label: string }) {
  const [editing, setEditing] = useState(false);
  const [replace, setReplace] = useState(false);
  function digit(key: string) {
    const previous = replace ? "" : value;
    let next = previous + key;
    if (key === "⌫") next = value.slice(0,-1);
    if (next === ".") next = "0.";
    if (/^\d{0,11}(?:\.\d{0,3})?$/.test(next)) set(next);
    setReplace(false);
  }
  return <div className="min-w-0 text-sm font-medium">Cantidad de {label}
    <div className="mt-1 flex min-h-12 items-stretch rounded-xl border border-line">
      <button type="button" aria-label="Restar uno" disabled={Number(value) <= 1} onClick={() => set(String((Math.round(Number(value)*1000)-1000)/1000))} className="grid size-12 shrink-0 place-items-center disabled:opacity-40"><Minus size={18}/></button>
      <button type="button" aria-label="Editar cantidad" aria-expanded={editing} onClick={() => { setReplace(true); setEditing(!editing); }} className="tabular min-w-0 flex-1 break-all bg-surface-soft px-1 text-lg font-bold">{value || "0"}</button>
      <button type="button" aria-label="Sumar uno" disabled={Number(value) >= 99999999999} onClick={() => set(String((Math.round(Number(value)*1000)+1000)/1000))} className="grid size-12 shrink-0 place-items-center"><Plus size={18}/></button>
    </div>
    {editing && <div className="mt-2 grid grid-cols-3 gap-1">
      {["1","2","3","4","5","6","7","8","9",".","0","⌫"].map(key =>
        <button className="min-h-12 rounded-lg bg-surface-soft text-base font-semibold" type="button" key={key} onClick={() => digit(key)}>{key === "." ? "," : key}</button>)}
      <button type="button" className="col-span-3 min-h-12 rounded-lg border border-line" onClick={() => setEditing(false)}>Listo</button>
    </div>}
  </div>;
}


// While a lot is being edited, buffer a keyboard burst separately. Enter sends
// the burst to the reader. Blur, paste or a pause commits manual text instead.
function BatchInput({value,edit,scan}:{value:string; edit:(s:string)=>void; scan:(s:string)=>boolean}) {
  const [draft,setDraft] = useState(value);
  const burst = useRef("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  function flush(next:string) {
    clearTimeout(timer.current);
    burst.current = "";
    edit(next);
  }
  return <label className="min-w-0 text-sm font-medium">Lote (opcional)
    <input value={draft} onChange={e=>{
      const text=e.target.value;
      setDraft(text);
      clearTimeout(timer.current);
      if(!burst.current) { flush(text); return; }
      timer.current=setTimeout(()=>flush(text),180);
    }} onKeyDown={event=>{
      if (event.key==="Enter") {
        event.preventDefault();
        if(burst.current.length >= 2) {
          clearTimeout(timer.current);
          const code=burst.current;
          burst.current="";
          setDraft(value);
          scan(code);
          event.currentTarget.blur();
          window.dispatchEvent(new Event("invex:focus-scanner"));
        } else flush(draft);
      } else if (event.key.length===1 && !event.ctrlKey && !event.metaKey) burst.current += event.key;
      else if(event.key!=="Shift") flush(draft);
    }} onBlur={()=>{ if(burst.current) flush(draft); }} maxLength={100} className="mt-1 block h-12 w-full rounded-xl border border-line px-3 text-base" />
  </label>;
}
