(async()=>{
 const status=document.getElementById("status"),fallback=document.getElementById("fallback");
 const title=document.getElementById("title"),loading=document.getElementById("loading"),contact=document.getElementById("contact-options");
 function show(heading,message,unavailable=false){if(title)title.textContent=heading;status.textContent=message;if(loading)loading.hidden=true;if(contact)contact.hidden=!unavailable;}
 const token=new URLSearchParams(location.hash.slice(1)).get("t");
 history.replaceState(null,"",location.pathname);
 if(!/^[A-Za-z0-9_-]{43}$/.test(token||"")){show("Enlace no disponible.","No pudimos acceder al documento. Podés solicitarme un nuevo enlace por el canal que prefieras.",true);return;}
 const base="https://gprhevdotoykofrxbufv.supabase.co",key="sb_publishable_vTBBhrnC-kevNf9AJeZiyw_zGG4AB_I";
 try{
  const r=await fetch(base+"/functions/v1/portfolio-crm-share?action=redeem",{method:"POST",headers:{apikey:key,"Content-Type":"application/json"},body:JSON.stringify({token}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)});
  const d=await r.json();if(!r.ok||d.status!=="ready")throw Error("unavailable");
  const u=new URL(d.url);if(u.origin!==base||!u.pathname.startsWith("/storage/v1/object/sign/cga-mail-outbound-share/")||!u.searchParams.has("token"))throw Error("invalid");
  fallback.href=u.href;fallback.hidden=false;show("Tu documento está listo.","La descarga debería comenzar automáticamente. Si no comienza, usá el botón.");
  location.assign(u.href);
 }catch{fallback.hidden=true;fallback.removeAttribute("href");show("Enlace no disponible.","El enlace venció, fue revocado o no está disponible. Podés solicitarme uno nuevo por el canal que prefieras.",true);}
})();