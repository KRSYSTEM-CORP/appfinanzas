"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Check, CirclePlus, KeyRound, Pencil, ShieldCheck, Trash2, UserCheck, UserRoundPlus, UsersRound, X } from "lucide-react";
import {
  createInvexCompanyRole,
  createInvexTeamUser,
  deleteInvexCompanyRole,
  updateInvexCompanyRole,
  updateInvexTeamUserAssignment,
  updateInvexTeamUserStatus,
} from "@/lib/actions";

export type TeamUserRow = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  status: "PENDING" | "ACTIVE" | "SUSPENDED";
  baseRole: "GERENTE" | "VENDEDOR";
  roleId: string | null;
  branchId: string | null;
  roleName: string;
  branchName: string;
};

export type TeamRoleRow = {
  id: string;
  name: string;
  permissions: string[];
  memberCount: number;
};

type BranchOption = { id: string; name: string; isActive: boolean };
type PermissionId = "invex" | "invex-purchases" | "invex-codes";
type ActionResult = { success: boolean; error?: string };

const PERMISSIONS: Array<{ id: PermissionId; label: string; detail: string }> = [
  { id: "invex", label: "Almacén y salidas", detail: "Consultar existencias y preparar retiros con escaneo." },
  { id: "invex-purchases", label: "Compras, entradas y reportes", detail: "Crear órdenes, confirmar recepciones y consultar historial." },
  { id: "invex-codes", label: "Generación de códigos", detail: "Crear códigos internos y etiquetas imprimibles." },
];

function displayName(user: TeamUserRow): string {
  return [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email;
}

function statusLabel(status: TeamUserRow["status"]): string {
  return status === "ACTIVE" ? "Activo" : status === "SUSPENDED" ? "Suspendido" : "Pendiente";
}

export function TeamManagement({ users, roles, branches, currentUserId }: {
  users: TeamUserRow[];
  roles: TeamRoleRow[];
  branches: BranchOption[];
  currentUserId: string;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"users" | "roles">("users");
  const [showUserForm, setShowUserForm] = useState(false);
  const [editingAssignment, setEditingAssignment] = useState<TeamUserRow | null>(null);
  const [editingRole, setEditingRole] = useState<TeamRoleRow | null | undefined>(undefined);
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  const filteredUsers = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("es");
    if (!needle) return users;
    return users.filter((user) => [displayName(user), user.email, user.roleName, user.branchName].some((value) => value.toLocaleLowerCase("es").includes(needle)));
  }, [query, users]);

  function runAction(action: () => Promise<ActionResult>, successMessage: string, after?: () => void) {
    setError("");
    setMessage("");
    startTransition(async () => {
      try {
        const result = await action();
        if (!result.success) {
          setError(result.error ?? "No se pudo guardar el cambio.");
          return;
        }
        setMessage(successMessage);
        after?.();
        router.refresh();
      } catch {
        setError("Ocurrió un error. Actualiza la página e intenta de nuevo.");
      }
    });
  }

  function createUser(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    if (data.get("password") !== data.get("passwordConfirmation")) {
      setError("Las contraseñas no coinciden.");
      return;
    }
    data.delete("passwordConfirmation");
    runAction(() => createInvexTeamUser(data), "La cuenta quedó creada.", () => {
      setShowUserForm(false);
      form.reset();
    });
  }

  function saveRole(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (editingRole === undefined) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const action = editingRole
      ? () => updateInvexCompanyRole(editingRole.id, data)
      : () => createInvexCompanyRole(data);
    runAction(action, editingRole ? "El rol se actualizó." : "El rol se creó.", () => {
      setEditingRole(undefined);
      form.reset();
    });
  }

  function saveAssignment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingAssignment) return;
    const data = new FormData(event.currentTarget);
    const roleId = String(data.get("roleId") ?? "");
    const branchId = String(data.get("branchId") ?? "");
    if (!roleId || !branchId) {
      setError("Selecciona un rol y una sucursal activa.");
      return;
    }
    runAction(
      () => updateInvexTeamUserAssignment(editingAssignment.id, roleId, branchId),
      "El rol y la sucursal se actualizaron.",
      () => setEditingAssignment(null),
    );
  }

  function removeRole(role: TeamRoleRow) {
    if (role.memberCount > 0) {
      setError("Asigna primero a sus usuarios a otro rol antes de eliminarlo.");
      return;
    }
    if (!window.confirm(`¿Eliminar el rol «${role.name}»?`)) return;
    runAction(() => deleteInvexCompanyRole(role.id), "El rol se eliminó.");
  }

  const activeUsers = users.filter((user) => user.status === "ACTIVE").length;
  const suspendedUsers = users.filter((user) => user.status === "SUSPENDED").length;

  return (
    <section className="mt-6">
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Summary label="Cuentas activas" value={String(activeUsers)} icon={<UserCheck className="size-4" />} />
        <Summary label="Cuentas suspendidas" value={String(suspendedUsers)} icon={<ShieldCheck className="size-4" />} />
        <Summary label="Roles creados" value={String(roles.length)} icon={<UsersRound className="size-4" />} />
      </div>

      <div className="overflow-hidden rounded-[22px] border border-line bg-surface shadow-sm">
        <div className="flex flex-col gap-4 border-b border-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="flex gap-1 rounded-xl bg-surface-soft p-1" role="tablist" aria-label="Administrar equipo">
            <button type="button" role="tab" aria-selected={tab === "users"} onClick={() => { setTab("users"); setError(""); setMessage(""); }} className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${tab === "users" ? "bg-surface text-ink shadow-sm" : "text-ink-muted hover:text-ink"}`}>Usuarios <span className="ml-1 text-[10px] text-ink-muted">{users.length}</span></button>
            <button type="button" role="tab" aria-selected={tab === "roles"} onClick={() => { setTab("roles"); setError(""); setMessage(""); }} className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${tab === "roles" ? "bg-surface text-ink shadow-sm" : "text-ink-muted hover:text-ink"}`}>Roles <span className="ml-1 text-[10px] text-ink-muted">{roles.length}</span></button>
          </div>
          {tab === "users" ? (
            <button type="button" onClick={() => { setShowUserForm(true); setError(""); setMessage(""); }} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-brand px-4 text-xs font-semibold text-white transition hover:bg-brand-deep"><UserRoundPlus className="size-4" />Agregar usuario</button>
          ) : (
            <button type="button" onClick={() => { setEditingRole(null); setError(""); setMessage(""); }} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-brand px-4 text-xs font-semibold text-white transition hover:bg-brand-deep"><CirclePlus className="size-4" />Crear rol</button>
          )}
        </div>

        {(error || message) && <div className="px-4 pt-4 sm:px-5">{error ? <p role="alert" className="flex items-start gap-2 rounded-xl border border-red/20 bg-red/5 px-3 py-2.5 text-xs leading-5 text-red"><AlertCircle className="mt-0.5 size-3.5 shrink-0" />{error}</p> : <p role="status" className="flex items-start gap-2 rounded-xl border border-green/20 bg-green/5 px-3 py-2.5 text-xs leading-5 text-green"><Check className="mt-0.5 size-3.5 shrink-0" />{message}</p>}</div>}

        {tab === "users" ? (
          <>
            <div className="border-b border-line px-4 py-3 sm:px-5">
              <label className="block"><span className="sr-only">Buscar usuario o rol</span><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar por nombre, correo, sucursal o rol" className="h-10 w-full rounded-xl border border-line bg-canvas px-3 text-xs outline-none transition placeholder:text-ink-muted/70 focus:border-brand focus:ring-4 focus:ring-brand/10 sm:max-w-[420px]" /></label>
            </div>
            {filteredUsers.length ? (
              <div className="divide-y divide-line">
                {filteredUsers.map((user) => {
                  const ownAccount = user.id === currentUserId;
                  const nextStatus = user.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
                  return (
                    <article key={user.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand"><span className="text-xs font-semibold">{(user.firstName[0] ?? user.email[0] ?? "I").toLocaleUpperCase("es")}{user.lastName[0]?.toLocaleUpperCase("es") ?? ""}</span></span>
                        <div className="min-w-0"><p className="truncate text-sm font-semibold">{displayName(user)}{ownAccount && <span className="ml-2 rounded-full bg-brand/10 px-2 py-0.5 text-[9px] font-semibold text-brand">Tú</span>}</p><p className="mt-0.5 truncate text-[11px] text-ink-muted">{user.email}{user.phone ? ` · ${user.phone}` : ""}</p><p className="mt-1 truncate text-[10px] text-ink-muted">{user.roleName} · {user.branchName}</p></div>
                      </div>
                      <div className="flex items-center justify-between gap-3 sm:justify-end">
                        <StatusPill status={user.status} />
                        {!ownAccount && <div className="flex flex-wrap justify-end gap-2">
                          <button type="button" disabled={pending || roles.length === 0 || !branches.some((branch) => branch.isActive)} onClick={() => { setEditingAssignment(user); setError(""); setMessage(""); }} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-line px-3 text-[11px] font-semibold text-ink-muted transition hover:bg-surface-soft hover:text-ink disabled:opacity-50"><Pencil className="size-3.5" />Editar acceso</button>
                          {user.status !== "PENDING" && <button type="button" disabled={pending} onClick={() => runAction(() => updateInvexTeamUserStatus(user.id, nextStatus), nextStatus === "ACTIVE" ? "La cuenta se reactivó." : "La cuenta se suspendió.")} className={`inline-flex h-9 items-center justify-center gap-2 rounded-xl border px-3 text-[11px] font-semibold transition disabled:opacity-60 ${nextStatus === "ACTIVE" ? "border-green/20 text-green hover:bg-green/5" : "border-line text-ink-muted hover:bg-surface-soft hover:text-ink"}`}>
                            {nextStatus === "ACTIVE" ? <UserCheck className="size-3.5" /> : <X className="size-3.5" />}{nextStatus === "ACTIVE" ? "Reactivar" : "Suspender"}
                          </button>}
                        </div>}
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : <EmptyState title={users.length ? "No encontramos cuentas" : "Aún no hay usuarios"} body={users.length ? "Prueba con otro nombre o correo." : "Agrega usuarios para darles acceso individual a Invex."} />}
          </>
        ) : (
          <div className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5 xl:grid-cols-3">
            {roles.map((role) => (
              <article key={role.id} className="flex min-h-[230px] flex-col rounded-2xl border border-line bg-canvas/60 p-4">
                <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="truncate text-sm font-semibold">{role.name}</h2><p className="mt-1 text-[10px] text-ink-muted">{role.memberCount} {role.memberCount === 1 ? "usuario asignado" : "usuarios asignados"}</p></div><span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand"><KeyRound className="size-4" /></span></div>
                <div className="mt-4 flex-1 space-y-2">{PERMISSIONS.map((permission) => { const granted = role.permissions.includes(permission.id); return <div key={permission.id} className="flex items-center gap-2 text-[10px]"><span className={`size-1.5 rounded-full ${granted ? "bg-green" : "bg-line"}`} /><span className={granted ? "font-medium text-ink" : "text-ink-muted"}>{permission.label}</span>{!granted && <span className="ml-auto text-ink-muted/70">Sin acceso</span>}</div>; })}</div>
                <div className="mt-4 flex gap-2 border-t border-line pt-3"><button type="button" onClick={() => setEditingRole(role)} className="inline-flex h-9 flex-1 items-center justify-center gap-2 rounded-xl border border-line bg-surface text-[11px] font-semibold text-ink-muted transition hover:bg-surface-soft hover:text-ink"><Pencil className="size-3.5" />Editar</button><button type="button" disabled={pending || role.memberCount > 0} title={role.memberCount > 0 ? "Asigna sus usuarios a otro rol primero" : "Eliminar rol"} onClick={() => removeRole(role)} className="inline-flex h-9 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-3 text-[11px] font-semibold text-ink-muted transition hover:border-red/20 hover:bg-red/5 hover:text-red disabled:cursor-not-allowed disabled:opacity-40"><Trash2 className="size-3.5" /><span className="sr-only">Eliminar</span></button></div>
              </article>
            ))}
            {roles.length === 0 && <div className="sm:col-span-2 xl:col-span-3"><EmptyState title="Aún no hay roles" body="Crea un rol para decidir qué módulos puede usar cada grupo de usuarios." /></div>}
          </div>
        )}
      </div>

      {showUserForm && <Modal title="Agregar usuario" onClose={() => setShowUserForm(false)}>
        <form onSubmit={createUser} className="space-y-4">
          <p className="text-xs leading-5 text-ink-muted">Cada persona tendrá su propio acceso de Invex. Comparte la contraseña temporal de forma segura.</p>
          <div className="grid gap-3 sm:grid-cols-2"><Field name="firstName" label="Nombre" required autoComplete="given-name" /><Field name="lastName" label="Apellido" required autoComplete="family-name" /></div>
          <Field name="email" label="Correo electrónico" type="email" required autoComplete="email" />
          <Field name="phone" label="Teléfono" type="tel" autoComplete="tel" />
          <Field name="password" label="Contraseña temporal" type="password" required minLength={8} autoComplete="new-password" />
          <Field name="passwordConfirmation" label="Confirma la contraseña" type="password" required minLength={8} autoComplete="new-password" />
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><span className="mb-1.5 block text-xs font-medium">Rol</span><select name="roleId" required defaultValue={roles[0]?.id ?? ""} className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-xs outline-none focus:border-brand"><option value="" disabled>Selecciona un rol</option>{roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}</select></label>
            <label className="block"><span className="mb-1.5 block text-xs font-medium">Sucursal</span><select name="branchId" required defaultValue={branches.find((branch) => branch.isActive)?.id ?? ""} className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-xs outline-none focus:border-brand"><option value="" disabled>Selecciona una sucursal</option>{branches.filter((branch) => branch.isActive).map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
          </div>
          {roles.length === 0 && <p className="rounded-xl border border-amber/20 bg-amber/5 px-3 py-2 text-xs text-amber">Crea un rol antes de agregar usuarios.</p>}
          <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end"><button type="button" onClick={() => setShowUserForm(false)} className="h-10 rounded-xl border border-line px-4 text-xs font-semibold text-ink-muted hover:bg-surface-soft">Cancelar</button><button type="submit" disabled={pending || roles.length === 0 || !branches.some((branch) => branch.isActive)} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-brand px-4 text-xs font-semibold text-white transition hover:bg-brand-deep disabled:opacity-50">{pending ? "Guardando…" : "Crear usuario"}</button></div>
        </form>
      </Modal>}

      {editingAssignment && <Modal title={`Editar acceso · ${displayName(editingAssignment)}`} onClose={() => setEditingAssignment(null)}>
        <form onSubmit={saveAssignment} className="space-y-4">
          <p className="text-xs leading-5 text-ink-muted">Cambia los permisos de módulo mediante el rol y define la sucursal que aparecerá al iniciar sesión.</p>
          <label className="block"><span className="mb-1.5 block text-xs font-medium">Rol</span><select name="roleId" required defaultValue={editingAssignment.roleId ?? roles[0]?.id ?? ""} className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-xs outline-none focus:border-brand"><option value="" disabled>Selecciona un rol</option>{roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}</select></label>
          <label className="block"><span className="mb-1.5 block text-xs font-medium">Sucursal asignada</span><select name="branchId" required defaultValue={editingAssignment.branchId ?? branches.find((branch) => branch.isActive)?.id ?? ""} className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-xs outline-none focus:border-brand"><option value="" disabled>Selecciona una sucursal</option>{branches.filter((branch) => branch.isActive).map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
          <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end"><button type="button" onClick={() => setEditingAssignment(null)} className="h-10 rounded-xl border border-line px-4 text-xs font-semibold text-ink-muted hover:bg-surface-soft">Cancelar</button><button type="submit" disabled={pending || roles.length === 0 || !branches.some((branch) => branch.isActive)} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-brand px-4 text-xs font-semibold text-white transition hover:bg-brand-deep disabled:opacity-50">{pending ? "Guardando…" : "Guardar acceso"}</button></div>
        </form>
      </Modal>}

      {editingRole !== undefined && <Modal title={editingRole ? "Editar rol" : "Crear rol"} onClose={() => setEditingRole(undefined)}>
        <form onSubmit={saveRole} className="space-y-4">
          <Field name="name" label="Nombre del rol" required defaultValue={editingRole?.name ?? ""} maxLength={60} placeholder="Ej. Almacenista" />
          <fieldset><legend className="text-xs font-semibold">Permisos de Invex</legend><div className="mt-2 space-y-2">{PERMISSIONS.map((permission) => <label key={permission.id} className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 transition hover:bg-surface-soft/60"><input type="checkbox" name="permissions" value={permission.id} defaultChecked={editingRole?.permissions.includes(permission.id) ?? false} className="mt-0.5 size-4 accent-brand" /><span className="min-w-0"><strong className="block text-xs font-semibold">{permission.label}</strong><span className="mt-0.5 block text-[10px] leading-4 text-ink-muted">{permission.detail}</span></span></label>)}</div></fieldset>
          {editingRole && <input type="hidden" name="roleId" value={editingRole.id} />}
          <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end"><button type="button" onClick={() => setEditingRole(undefined)} className="h-10 rounded-xl border border-line px-4 text-xs font-semibold text-ink-muted hover:bg-surface-soft">Cancelar</button><button type="submit" disabled={pending} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-brand px-4 text-xs font-semibold text-white transition hover:bg-brand-deep disabled:opacity-50">{pending ? "Guardando…" : editingRole ? "Guardar cambios" : "Crear rol"}</button></div>
        </form>
      </Modal>}
    </section>
  );
}

function Field({ name, label, type = "text", required = false, autoComplete, minLength, maxLength, defaultValue, placeholder }: {
  name: string;
  label: string;
  type?: string;
  required?: boolean;
  autoComplete?: string;
  minLength?: number;
  maxLength?: number;
  defaultValue?: string;
  placeholder?: string;
}) {
  return <label className="block"><span className="mb-1.5 block text-xs font-medium">{label}</span><input name={name} type={type} required={required} autoComplete={autoComplete} minLength={minLength} maxLength={maxLength} defaultValue={defaultValue} placeholder={placeholder} className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-xs outline-none transition placeholder:text-ink-muted/70 focus:border-brand focus:ring-4 focus:ring-brand/10" /></label>;
}

function Summary({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return <article className="rounded-[18px] border border-line bg-surface px-4 py-3.5"><div className="flex items-center justify-between gap-3"><p className="text-[11px] text-ink-muted">{label}</p><span className="grid size-8 place-items-center rounded-xl bg-surface-soft text-ink-muted">{icon}</span></div><p className="tabular mt-1 text-xl font-semibold tracking-tight">{value}</p></article>;
}

function StatusPill({ status }: { status: TeamUserRow["status"] }) {
  const tone = status === "ACTIVE" ? "bg-green/10 text-green" : status === "SUSPENDED" ? "bg-red/10 text-red" : "bg-amber/10 text-amber";
  return <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${tone}`}>{statusLabel(status)}</span>;
}

function EmptyState({ title, body }: { title: string; body: string }) {
  return <div className="px-5 py-12 text-center"><span className="mx-auto grid size-11 place-items-center rounded-2xl bg-surface-soft text-ink-muted"><UsersRound className="size-5" /></span><h2 className="mt-3 text-sm font-semibold">{title}</h2><p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-ink-muted">{body}</p></div>;
}

function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/35 p-0 backdrop-blur-sm sm:items-center sm:p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section role="dialog" aria-modal="true" aria-label={title} className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-[24px] border border-line bg-surface p-4 shadow-card sm:rounded-[24px] sm:p-6"><div className="mb-5 flex items-start justify-between gap-3"><div><p className="text-xs font-medium text-ink-muted">Equipo de Invex</p><h2 className="mt-1 text-xl font-semibold tracking-tight">{title}</h2></div><button type="button" onClick={onClose} aria-label="Cerrar" className="grid size-9 place-items-center rounded-xl border border-line text-ink-muted transition hover:bg-surface-soft hover:text-ink"><X className="size-4" /></button></div>{children}</section></div>;
}
