(async()=>{
 const status=document.getElementById("status"),fallback=document.getElementById("fallback");
 const token=new URLSearchParams(location.hash.slice(1)).get("t");
 history.replaceState(null,"",location.pathname);
 if(!/^[A-Za-z0-9_-]{43}$/.test(token||"")){status.textContent="Enlace inválido o no disponible.";return;}
 const base="https://gprhevdotoykofrxbufv.supabase.co",key="sb_publishable_vTBBhrnC-kevNf9AJeZiyw_zGG4AB_I";
 try{
  const r=await fetch(base+"/functions/v1/portfolio-crm-share-browser-qa?action=redeem",{method:"POST",headers:{apikey:key,"Content-Type":"application/json"},body:JSON.stringify({token}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)});
  const d=await r.json();if(!r.ok||d.status!=="ready")throw Error("unavailable");
  const u=new URL(d.url);if(u.origin!==base||!u.pathname.startsWith("/storage/v1/object/sign/cga-mail-share-qa/")||!u.searchParams.has("token"))throw Error("invalid");
  fallback.href=u.href;fallback.hidden=false;status.textContent="Tu descarga debería comenzar automáticamente. Si no comienza, usá el enlace de descarga.";
  location.assign(u.href);
 }catch{status.textContent="El enlace venció, fue revocado o no está disponible. Solicitá un nuevo enlace.";}
})();