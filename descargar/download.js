(async()=>{
 const status=document.getElementById("status"),fallback=document.getElementById("fallback");
 const title=document.getElementById("title"),loading=document.getElementById("loading"),contact=document.getElementById("contact-options");
 const mark=document.getElementById("success-mark"),followup=document.getElementById("followup"),eyebrow=document.getElementById("eyebrow");
 function show(heading,message,unavailable=false){if(title)title.textContent=heading;status.textContent=message;if(loading)loading.hidden=true;if(contact)contact.hidden=!unavailable;if(mark)mark.hidden=true;if(followup)followup.hidden=true;if(eyebrow)eyebrow.textContent="Documento compartido · PDF";}
 function initiated(){show("Gracias por tu tiempo.","Quedo atento a tus comentarios. Si te parece oportuno, podemos coordinar una reunión para conversar con mayor detalle.");if(mark)mark.hidden=false;if(followup)followup.hidden=false;if(eyebrow)eyebrow.textContent="Documento compartido · Descarga iniciada";title.closest(".copy").dataset.download="initiated";fallback.classList.add("retry");fallback.lastChild.textContent=" ¿No se descargó? Volver a descargar.";
 }
 const token=new URLSearchParams(location.hash.slice(1)).get("t");
 const slug=new URLSearchParams(location.search).get("documento");
 history.replaceState(null,"",location.pathname+(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug||"")&&slug.length<=64?"?documento="+slug:""));
 if(!/^[A-Za-z0-9_-]{43}$/.test(token||"")){show("Enlace no disponible.","No pudimos acceder al documento. Podés solicitarme un nuevo enlace por el canal que prefieras.",true);return;}
 const base="https://gprhevdotoykofrxbufv.supabase.co",key="sb_publishable_vTBBhrnC-kevNf9AJeZiyw_zGG4AB_I";
 try{
  const r=await fetch(base+"/functions/v1/portfolio-crm-share?action=redeem",{method:"POST",headers:{apikey:key,"Content-Type":"application/json"},body:JSON.stringify({token}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)});
  const d=await r.json();if(!r.ok||d.status!=="ready")throw Error("unavailable");
  const u=new URL(d.url);if(u.origin!==base||!u.pathname.startsWith("/storage/v1/object/sign/cga-mail-outbound-share/")||!u.searchParams.has("token"))throw Error("invalid");
  fallback.href=u.href;fallback.hidden=false;
  location.assign(u.href);
  initiated();
 }catch{fallback.hidden=true;fallback.removeAttribute("href");show("Enlace no disponible.","El enlace venció, fue revocado o no está disponible. Podés solicitarme uno nuevo por el canal que prefieras.",true);}
})();