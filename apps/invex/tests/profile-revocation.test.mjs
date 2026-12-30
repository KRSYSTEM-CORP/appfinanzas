import test from "node:test";
import assert from "node:assert/strict";
import { createRequire, Module } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const require=createRequire(import.meta.url);
const ts=require("typescript");
const lib=join(dirname(dirname(fileURLToPath(import.meta.url))),"lib");
function compile(name) {
  const path=join(lib,name+".ts");
  const js=ts.transpileModule(readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const mod=new Module(path);
  mod.filename=path;mod.paths=Module._nodeModulePaths(dirname(path));mod._compile(js,path);
  return mod.exports;
}
let version=3;
const session={userId:"u",companyId:"c",tokenVersion:3,sharedProfiles:true};
const events=[];
const tenant={
  withTenant:async (_id,fn)=>fn({company:{findUnique:async()=>({sharedLoginUserId:"admin"})}}),
  withExclusiveTenant:async (s,fn)=>{
    assert.equal(s.companyId,"c");assert.equal(s.userId,"u");assert.equal(s.tokenVersion,version);
    return fn({user:{update:async args=>{
      assert.deepEqual(args.where,{id:"u"});
      assert.deepEqual(args.data,{tokenVersion:{increment:1}});
      events.push("revoke");version++;return {tokenVersion:version};
    }}});
  }
};
const mocks={
  "server-only":{},
  "next/headers":{cookies:async()=>({set(){}})},
  "@/lib/tenant":tenant,
  "@/lib/session-cookie":{invexSessionCookieName:()=>"session",invexLegacySessionCookieName:()=>"legacy",invexSessionCookieOptions:()=>({})},
  "next/cache":{revalidatePath(){}},
  "@/lib/guards":{},
  "@/lib/password":{},
  "@/lib/rate-limit":{},
  "@/lib/profile-ticket":{setProfileTicket:async (cid,uid,v)=>{events.push(["ticket",cid,uid,v]);},clearProfileTicket:async()=>{}},
};
const original=Module._load;
let auth,profiles;
try{
  Module._load=function(request,...args){return Object.hasOwn(mocks,request)?mocks[request]:original.call(this,request,...args);};
  auth=compile("auth");
  mocks["@/lib/auth"]={...auth,getSession:async()=>session,clearSessionCookie:async()=>{events.push("clear");}};
  profiles=compile("profile-actions");
}finally{Module._load=original;}
test("revoca las sesiones del perfil antes de emitir el ticket de cambio",async()=>{
  assert.deepEqual(await profiles.switchProfile(),{success:true});
  assert.deepEqual(events,["revoke",["ticket","c","u",4],"clear"]);
  assert.equal(version,4);
});
test("el cierre de cuenta individual conserva su versión",async()=>{
  assert.equal(await auth.revokeProfileSession({...session,sharedProfiles:false}),3);
  assert.equal(version,4);
});
let assigned=0;
let targetRole="GERENTE";
const actionMocks={
  "next/navigation":{},"next/cache":{},"next/headers":{},
  "@/lib/guards":{requireInvexTeamAdmin:async()=>({userId:"actor",companyId:"c"})},
  "@/lib/tenant":{withExclusiveTenant:async (_s,fn)=>fn({
    user:{
      findFirst:async()=>({id:"target",status:"ACTIVE",role:targetRole}),
      updateMany:async()=>{assigned++;return {count:1};}
    },
    companyRole:{findFirst:async()=>({id:"role"})},
    branch:{findFirst:async()=>({id:"branch"})}
  })},
};
let actions;
try{
  Module._load=function(request,...args){
    if(Object.hasOwn(actionMocks,request))return actionMocks[request];
    if(request.startsWith("@/lib/"))return {};
    return original.call(this,request,...args);
  };
  actions=compile("actions");
}finally{Module._load=original;}
test("un gerente no puede recibir una asignación que aparenta restringir sus permisos",async()=>{
  const result=await actions.updateInvexTeamUserAssignment("target","role","branch");
  assert.equal(result.success,false);assert.equal(assigned,0);
  targetRole="VENDEDOR";
  assert.equal((await actions.updateInvexTeamUserAssignment("target","role","branch")).success,true);
  assert.equal(assigned,1);
});
