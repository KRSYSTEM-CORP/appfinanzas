"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { switchProfile } from "@/lib/profile-actions";
const IDLE_MS=15*60_000;
export function ProfileAutoLock() {
  const router=useRouter();
  useEffect(()=>{
    let last=Date.now(),locking=false;
    const check=()=>{
      if(!locking && Date.now()-last>=IDLE_MS){
        locking=true;
        void switchProfile().then(result=>router.replace(result.success ? "/perfiles" : "/login")).catch(()=>{locking=false;router.replace("/login");});
      }
    };
    const activity=()=>{check();if(!locking)last=Date.now();};
    const timer=window.setInterval(check,15_000);
    window.addEventListener("pointerdown",activity);
    window.addEventListener("keydown",activity);
    document.addEventListener("visibilitychange",check);
    return ()=>{window.clearInterval(timer);window.removeEventListener("pointerdown",activity);window.removeEventListener("keydown",activity);document.removeEventListener("visibilitychange",check);};
  },[router]);
  return null;
}
