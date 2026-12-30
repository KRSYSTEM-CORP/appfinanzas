import { redirect } from "next/navigation";
import { readProfileTicket } from "@/lib/profile-ticket";
import { withTenant } from "@/lib/tenant";
import { ProfilePicker } from "@/components/profile-picker";
export const dynamic = "force-dynamic";
export default async function ProfilesPage() {
  const t = await readProfileTicket();
  if (!t) redirect("/login");
  const data = await withTenant(t.cid, async tx => {
    const company = await tx.company.findUnique({where:{id:t.cid},select:{name:true,approvalStatus:true,sharedLoginUserId:true}});
    const anchor = await tx.user.findFirst({where:{id:t.anchor,companyId:t.cid,status:"ACTIVE"},select:{tokenVersion:true}});
    if (!company?.sharedLoginUserId || company.approvalStatus !== "APPROVED" || anchor?.tokenVersion !== t.version) return null;
    const users = await tx.user.findMany({where:{companyId:t.cid,status:"ACTIVE",pinHash:{not:null}},select:{id:true,firstName:true,lastName:true,role:true},orderBy:{firstName:"asc"}});
    return {company:company.name, users:users.map(u=>({id:u.id,name:[u.firstName,u.lastName].filter(Boolean).join(" ") || "Usuario",role:u.role}))};
  });
  if (!data) redirect("/login");
  return <ProfilePicker company={data.company} users={data.users} />;
}
