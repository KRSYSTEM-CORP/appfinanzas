"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setTeamPin, enableProfiles, disableProfiles, createTeamProfile } from "@/lib/profile-actions";
export function ProfileSettings({users,enabled,roles,branches}:{roles:{id:string;name:string}[];branches:{id:string;name:string;isActive:boolean}[];users:{id:string;name:string;hasPin:boolean;active:boolean}[];enabled:boolean}) {
  const router=useRouter();
  const [user,setUser]=useState(""),[pin,setPin]=useState(""),[msg,setMsg]=useState(""),[pending,start]=useTransition();
  const button="min-h-11 rounded-xl bg-brand px-4 text-sm font-semibold text-white disabled:opacity-50";
  function run(action:()=>Promise<{success:boolean;error?:string}>,destination?:string) {
    setMsg("");start(async()=>{try {const r=await action();if(!r.success){setMsg(r.error||"No se pudo guardar.");return;}setPin("");setMsg("Cambios guardados.");if(destination)router.replace(destination);router.refresh();}catch{setMsg("No se pudo conectar.");}});
  }
  return <section className="mt-5 rounded-2xl border border-line bg-surface p-5">
    <h2 className="text-lg font-semibold">Acceso por perfiles</h2>
    <p className="mt-1 text-sm text-ink-muted">Asigna un PIN único de cuatro números a cada persona. El correo compartido será el de tu cuenta administradora al activar esta opción.</p>
    <details className="mt-4"><summary className="cursor-pointer text-sm font-semibold text-brand">Crear perfil sin correo individual</summary>
      <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={e=>{e.preventDefault();const form=new FormData(e.currentTarget);run(()=>createTeamProfile(form));}}>
        <label className="text-sm">Nombre<input name="name" required maxLength={80} className="mt-1 block h-11 w-full rounded-xl border border-line px-3"/></label>
        <label className="text-sm">Rol<select name="roleId" required className="mt-1 block h-11 w-full rounded-xl border border-line bg-surface px-3"><option value="">Seleccionar</option>{roles.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
        <label className="text-sm">Sucursal<select name="branchId" required className="mt-1 block h-11 w-full rounded-xl border border-line bg-surface px-3"><option value="">Seleccionar</option>{branches.filter(b=>b.isActive).map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <label className="text-sm">PIN<input name="pin" type="password" inputMode="numeric" pattern="[0-9]{4}" required maxLength={4} className="mt-1 block h-11 w-full rounded-xl border border-line px-3"/></label>
        <button disabled={pending} className={button}>Crear perfil</button>
      </form>
    </details>
    <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={e=>{e.preventDefault();run(()=>setTeamPin(user,pin));}}>
      <label className="text-sm">Perfil<select required value={user} onChange={e=>setUser(e.target.value)} className="mt-1 block h-11 rounded-xl border border-line bg-surface px-3"><option value="">Seleccionar</option>{users.filter(u=>u.active).map(u=><option key={u.id} value={u.id}>{u.name} {u.hasPin?"· PIN configurado":""}</option>)}</select></label>
      <label className="text-sm">Nuevo PIN<input required type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={pin} onChange={e=>setPin(e.target.value.replace(/\D/g,""))} className="mt-1 block h-11 w-28 rounded-xl border border-line px-3"/></label>
      <button disabled={pending || !user} className={button}>Guardar PIN</button>
    </form>
    <button type="button" disabled={pending} onClick={()=>run(enabled?disableProfiles:enableProfiles,enabled?"/login":"/perfiles")} className={button+" mt-4"}>{enabled?"Desactivar acceso compartido":"Activar acceso compartido"}</button>
    <p className="mt-2 text-xs text-ink-muted">Configura primero tu propio PIN y el de cada operario. Al activar, las cuentas individuales dejarán de iniciar sesión directamente.</p>
    {msg && <p role="status" className="mt-2 text-sm">{msg}</p>}
  </section>
}
