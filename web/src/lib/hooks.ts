import { useEffect, useState } from "react";

// Re-renders the owner once per interval so relative values stay current.
export function useNow(interval=1000) {
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{
    const id=setInterval(()=>setNow(Date.now()),interval);
    return ()=>clearInterval(id);
  },[interval]);
  return now;
}
