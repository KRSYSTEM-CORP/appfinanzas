"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { UserRound, LockKeyhole } from "lucide-react";
import { unlockProfile } from "@/lib/profile-actions";
export function ProfilePicker({company,users}:{company:string;users:{id:string;name:string;role:string}[]}) {
  const router=useRouter();
  const [selected,setSelected]=useState<string|null>(null), [pin,setPin]=useState(""), [error,setError]=useState("");
  const [pending,start]=useTransition();
  function submit(e:React.FormEvent) {
    e.preventDefault(); if (!selected) return;
    start(async()=>{try {const r=await unlockProfile(selected,pin); if (!r.success) {setError(r.error);setPin("");return;} router.replace("/");router.refresh();} catch {setError("No se pudo conectar. Intenta de nuevo.");}});
  }
  return <main className="min-h-screen bg-canvas px-4 py-12"><div className="mx-auto max-w-3xl rounded-3xl border border-line bg-surface p-6 sm:p-10">
    <p className="text-sm font-semibold text-brand">INVEX · {company}</p>
    <h1 className="mt-3 text-3xl font-semibold">{selected ? "Introduce tu PIN" : "¿Quién está usando INVEX?"}</h1>
    {selected ? <form onSubmit={submit} className="mt-6 max-w-sm space-y-4">
      <p className="flex items-center gap-2"><LockKeyhole size={18}/>{users.find(u=>u.id===selected)?.name}</p>
      <input autoFocus type="password" inputMode="numeric" autoComplete="off" aria-label="PIN personal" value={pin} maxLength={4} pattern="[0-9]{4}" required onChange={e=>setPin(e.target.value.replace(/\D/g,""))} className="h-14 w-full rounded-xl border border-line px-4 text-2xl tracking-[.4em]" />
      {error && <p role="alert" className="text-red">{error}</p>}
      <button disabled={pending} className="min-h-12 w-full rounded-xl bg-brand px-5 text-white">Desbloquear</button>
      <button type="button" onClick={()=>{setSelected(null);setPin("");setError("");}} className="min-h-12 text-brand">Cambiar perfil</button>
    </form> : <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">{users.map(u=><button key={u.id} onClick={()=>setSelected(u.id)} className="flex min-h-32 flex-col items-center justify-center gap-2 rounded-2xl border border-line bg-surface-soft p-3"><span className="grid size-14 place-items-center rounded-full bg-brand text-white"><UserRound size={28}/></span><span className="font-semibold">{u.name}</span></button>)}</div>}
    {!selected && users.length===0 && <p className="mt-4">No hay perfiles con PIN configurado. Contacta al administrador.</p>}
    <a href="/login" className="mt-6 inline-block text-sm text-brand">Volver al inicio de sesión</a>
  </div></main>
}
