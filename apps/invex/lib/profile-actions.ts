"use server";
import { revalidatePath } from "next/cache";
import { getSession, clearSessionCookie, setSessionCookie, computePinKey, pinProblem, revokeProfileSession } from "@/lib/auth";
import { requireInvexTeamAdmin } from "@/lib/guards";
import { withTenant, withExclusiveTenant } from "@/lib/tenant";
import { hashPassword, verifyPassword, PasswordCapacityError } from "@/lib/password";
import { reserveRateLimitAttempt, releaseRateLimitAttempt } from "@/lib/rate-limit";
import { readProfileTicket, setProfileTicket, clearProfileTicket } from "@/lib/profile-ticket";
import { headers } from "next/headers";

type Result = {success:true} | {success:false; error:string};
export async function setTeamPin(userId: string, pin: string): Promise<Result> {
  const session = await requireInvexTeamAdmin();
  const issue = pinProblem(pin);
  if (issue) return {success:false,error:issue};
  try {
    const key = computePinKey(session.companyId,pin);
    const hash = await hashPassword(key);
    await withExclusiveTenant(session, async tx => {
      const user = await tx.user.findFirst({where:{id:userId,companyId:session.companyId,status:"ACTIVE"},select:{id:true}});
      if (!user) throw new Error("Perfil no disponible.");
      await tx.user.update({where:{id:user.id},data:{pinKey:key,pinHash:hash,tokenVersion:{increment:1}}});
    });
    if(userId===session.userId) await setSessionCookie({uid:session.userId,cid:session.companyId,companyName:session.companyName,bid:session.branchId,tv:session.tokenVersion+1,pk:session.sharedProfiles || undefined});
    revalidatePath("/equipo");
    return {success:true};
  } catch (error) {
    return {success:false,error:error instanceof PasswordCapacityError ? error.message : "No se pudo guardar el PIN. Puede estar asignado a otro perfil."};
  }
}
export async function enableProfiles(): Promise<Result> {
  const session = await requireInvexTeamAdmin();
  try {
    await withExclusiveTenant(session, async tx => {
      const self = await tx.user.findFirst({where:{id:session.userId,companyId:session.companyId,status:"ACTIVE"},select:{pinHash:true,passwordHash:true}});
      const company = await tx.company.findUnique({where:{id:session.companyId},select:{sharedLoginUserId:true}});
      if (!self?.pinHash || !self.passwordHash || company?.sharedLoginUserId) throw new Error("Configura primero tu PIN y verifica que el acceso no esté activo.");
      await tx.user.updateMany({where:{companyId:session.companyId},data:{tokenVersion:{increment:1}}});
      await tx.company.update({where:{id:session.companyId},data:{sharedLoginUserId:session.userId}});
    });
    await setProfileTicket(session.companyId,session.userId,session.tokenVersion+1);
    await clearSessionCookie();
    return {success:true};
  } catch { return {success:false,error:"Configura primero tu PIN y verifica que el acceso no esté activo."}; }
}
export async function disableProfiles(): Promise<Result> {
  const session = await requireInvexTeamAdmin();
  await withExclusiveTenant(session, async tx => {
    await tx.user.updateMany({where:{companyId:session.companyId},data:{tokenVersion:{increment:1}}});
    await tx.company.update({where:{id:session.companyId},data:{sharedLoginUserId:null}});
  });
  await clearSessionCookie();
  await clearProfileTicket();
  return {success:true};
}
export async function switchProfile(): Promise<Result> {
  const session = await getSession();
  if (!session) return {success:false,error:"Inicia sesión de nuevo."};
  const company = await withTenant(session.companyId,tx => tx.company.findUnique({where:{id:session.companyId},select:{sharedLoginUserId:true}}));
  if (!company?.sharedLoginUserId) return {success:false,error:"El acceso por perfiles no está activo."};
  const version=await revokeProfileSession(session);
  await setProfileTicket(session.companyId,session.userId,version);
  await clearSessionCookie();
  return {success:true};
}
export async function unlockProfile(userId: string, pin: string): Promise<Result> {
  const ticket = await readProfileTicket();
  if (!ticket || !/^\d{4}$/.test(pin) || !/^[a-zA-Z0-9_-]{1,128}$/.test(userId)) return {success:false,error:"Acceso vencido o PIN incorrecto."};
  const h = await headers();
  const ip=h.get("x-forwarded-for")?.split(",")[0] || "unknown";
  const scopes:[string,string,number][]=[
    ["profile-ip",ip,80],["profile-company",ticket.cid,40],["profile-user",ticket.cid+":"+userId,5]
  ];
  const attempts:{scope:string;identifier:string;id:string}[]=[];
  for(const [scope,identifier,limit] of scopes){
    const id=await reserveRateLimitAttempt(scope,identifier,limit,900_000);
    if(!id)return {success:false,error:"Demasiados intentos. Espera 15 minutos."};
    attempts.push({scope,identifier,id});
  }
  try {
    const key = computePinKey(ticket.cid,pin);
    const data = await withTenant(ticket.cid, async tx => {
      const company = await tx.company.findUnique({where:{id:ticket.cid},select:{name:true,approvalStatus:true,sharedLoginUserId:true}});
      const anchor = await tx.user.findFirst({where:{id:ticket.anchor,companyId:ticket.cid,status:"ACTIVE"},select:{tokenVersion:true}});
      const user = await tx.user.findFirst({where:{id:userId,companyId:ticket.cid,status:"ACTIVE",pinKey:key},select:{id:true,pinHash:true,tokenVersion:true,branchId:true,role:true,roleId:true}});
      if (!company?.sharedLoginUserId || company.approvalStatus !== "APPROVED" || anchor?.tokenVersion !== ticket.version || !user?.pinHash) return null;
      const branch = user.branchId ? await tx.branch.findFirst({where:{id:user.branchId,companyId:ticket.cid,isActive:true},select:{id:true}})
        : await tx.branch.findFirst({where:{companyId:ticket.cid,isActive:true},orderBy:{createdAt:"asc"},select:{id:true}});
      const role = user.roleId ? await tx.companyRole.findFirst({where:{id:user.roleId,companyId:ticket.cid},select:{permissions:true}}) : null;
      if (!branch || (user.role !== "GERENTE" && !role?.permissions.some(p => ["invex","invex-purchases","invex-codes"].includes(p)))) return null;
      return {company,user,branch};
    });
    if (!data || !await verifyPassword(key,data.user.pinHash!)) return {success:false,error:"Perfil o PIN incorrecto."};
    await Promise.all(attempts.map(a=>releaseRateLimitAttempt(a.scope,a.identifier,a.id)));
    await setSessionCookie({uid:data.user.id,cid:ticket.cid,companyName:data.company.name,bid:data.branch.id,tv:data.user.tokenVersion,pk:true});
    await clearProfileTicket();
    return {success:true};
  } catch (error) {
    return {success:false,error:error instanceof PasswordCapacityError ? error.message : "No se pudo desbloquear el perfil."};
  }
}


export async function switchProfileAndRedirect() {
  const { redirect } = await import("next/navigation");
  const result = await switchProfile();
  redirect(result.success ? "/perfiles" : "/");
}

export async function createTeamProfile(form:FormData):Promise<Result> {
  const session=await requireInvexTeamAdmin();
  const name=String(form.get("name")??"").trim();
  const roleId=String(form.get("roleId")??""), branchId=String(form.get("branchId")??""), pin=String(form.get("pin")??"");
  const issue=pinProblem(pin);
  if(!name || name.length>80 || issue) return {success:false,error:issue || "Escribe un nombre válido."};
  try {
    const key=computePinKey(session.companyId,pin), hash=await hashPassword(key);
    await withExclusiveTenant(session,async tx=>{
      const [role,branch,actor]=await Promise.all([
        tx.companyRole.findFirst({where:{id:roleId,companyId:session.companyId},select:{id:true}}),
        tx.branch.findFirst({where:{id:branchId,companyId:session.companyId,isActive:true},select:{id:true}}),
        tx.user.findFirst({where:{id:session.userId,companyId:session.companyId},select:{email:true}})
      ]);
      if(!role || !branch || !actor) throw new Error("Datos no disponibles");
      await tx.user.create({data:{companyId:session.companyId,email:actor.email,firstName:name,role:"VENDEDOR",roleId:role.id,branchId:branch.id,status:"ACTIVE",pinKey:key,pinHash:hash},select:{id:true}});
    });
    revalidatePath("/equipo");
    return {success:true};
  } catch {return {success:false,error:"No se pudo crear el perfil. Revisa el rol, la sucursal y que el PIN sea único."};}
}
