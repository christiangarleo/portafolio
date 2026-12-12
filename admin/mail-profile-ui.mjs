import {PROFILE_ACCOUNTS,encodeProfilePhoto,validateProfile} from "./mail-profile.mjs?v=1";
export function mountMailProfile({root,store,actor,confirm}){
 const make=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
 const button=text=>{const e=make("button",text);e.type="button";return e;};
 const field=(title,input)=>{const label=make("label",title);label.append(input);return label;};
 const toggle=button("Mi perfil"),dialog=make("dialog"),title=make("h2","Mi perfil"),close=button("Cerrar"),save=button("Guardar perfil"),refresh=button("Actualizar"),remove=button("Eliminar fotografía"),reuse=button("Usar fotografía del portafolio"),reuseAlt=button("Usar retrato editorial");
 dialog.id="cgaMailProfileDialog";dialog.className="cgaSignatureDialog cgaFormControls";title.id="cgaMailProfileTitle";dialog.setAttribute("aria-labelledby",title.id);toggle.setAttribute("aria-haspopup","dialog");toggle.setAttribute("aria-controls",dialog.id);toggle.setAttribute("aria-expanded","false");
 const header=make("div");header.className="cgaSignatureHeader";header.append(title,close);
 const content=make("div");content.className="cgaSignatureContent";
 const footer=make("div");footer.className="cgaSignatureFooter";
 const preview=make("img");preview.alt="Fotografía de Mi perfil";preview.width=96;preview.height=96;preview.style.cssText="object-fit:cover;border-radius:50%;display:block;max-width:100%";
 const empty=make("p","Sin fotografía"),file=make("input");file.type="file";file.accept="image/jpeg,image/png,image/webp";
 const hola=make("input"),correo=make("input"),preferred=make("select");for(const input of [hola,correo]){input.type="text";input.maxLength=80;input.autocomplete="off";}
 for(const address of PROFILE_ACCOUNTS)preferred.append(new Option(address,address));
 const status=make("p");status.setAttribute("role","status");status.setAttribute("aria-live","polite");
 const actions=make("div");actions.className="row";actions.append(reuse,reuseAlt,remove);
 content.append(make("p","Identidad privada de CGA Mail. Gmail y Outlook deciden el avatar externo. La foto no se adjunta a los correos."),preview,empty,field("Cargar o cambiar fotografía (JPG, PNG, WebP)",file),actions,field("Nombre visible · "+PROFILE_ACCOUNTS[0],hola),field("Nombre visible · "+PROFILE_ACCOUNTS[1],correo),field("Remitente predeterminado para nuevos correos",preferred),make("p","Los nombres se guardan en CGA; la activación del nombre de envío requiere la integración del servidor."),refresh);
 footer.append(status,save);dialog.append(header,content,footer);root.replaceChildren(toggle,dialog);
 let epoch=0,working=false,loaded=false,revision=null,photo=null,baseline=null,owner=null;
 const controls=[file,hola,correo,preferred,remove,reuse,reuseAlt,save];
 const value=()=>({name_hola:hola.value,name_correo:correo.value,default_sender:preferred.value,photo});
 const current=g=>g===epoch&&owner&&actor()===owner&&dialog.open;
 const dirty=()=>loaded&&JSON.stringify(value())!==baseline;
 function paint(){if(photo){preview.src=photo;preview.hidden=false;preview.style.display="block";empty.hidden=true;}else{preview.removeAttribute("src");preview.hidden=true;preview.style.display="none";empty.hidden=false;}}
 function lock(){for(const c of controls)c.disabled=working||!loaded;remove.disabled=working||!loaded||!photo;refresh.disabled=working;close.disabled=working;toggle.disabled=working;}
 function fill(r){revision=r.revision;photo=r.value.photo;hola.value=r.value.name_hola;correo.value=r.value.name_correo;preferred.value=r.value.default_sender;file.value="";loaded=true;baseline=JSON.stringify(value());paint();}
 async function run(fn){if(working||!owner)return;const g=epoch;working=true;lock();try{await fn(g);}catch(e){if(current(g))status.textContent=e.message||"No se pudo completar.";}finally{working=false;lock();}}
 function reset(){epoch++;owner=null;loaded=false;revision=null;photo=null;baseline=null;hola.value="";correo.value="";preferred.value=PROFILE_ACCOUNTS[0];file.value="";status.textContent="";paint();if(dialog.open)dialog.close();toggle.setAttribute("aria-expanded","false");lock();}
 async function load(){await run(async g=>{loaded=false;lock();status.textContent="Cargando perfil…";const r=await store.load();if(!current(g))return;fill(r);status.textContent="Perfil actualizado.";});}
 async function requestClose(){if(working)return;const g=epoch;if(dirty()&&!await confirm("¿Cerrar sin guardar los cambios del perfil?"))return;if(current(g))dialog.close();}
 toggle.onclick=()=>{if(!actor()||dialog.open||working)return;owner=actor();epoch++;loaded=false;dialog.showModal();toggle.setAttribute("aria-expanded","true");void load();};
 close.onclick=()=>void requestClose();dialog.addEventListener("cancel",e=>{e.preventDefault();void requestClose();});dialog.addEventListener("close",()=>{reset();if(toggle.isConnected&&toggle.getClientRects().length)toggle.focus();});
 refresh.onclick=async()=>{const g=epoch;if(dirty()&&!await confirm("¿Descartar los cambios y actualizar el perfil?"))return;if(current(g))void load();};
 remove.onclick=()=>{if(!loaded||working)return;photo=null;file.value="";paint();lock();status.textContent="Fotografía retirada. Guardá para confirmar.";};
 function selectPhoto(getFile){void run(async g=>{if(!loaded)return;const data=await encodeProfilePhoto(await getFile());if(!current(g))return;photo=data;file.value="";paint();status.textContent="Fotografía preparada. Guardá para confirmar.";});}
 file.onchange=()=>{const selected=file.files?.[0];if(selected)selectPhoto(async()=>selected);};
 function useAsset(path){selectPhoto(async()=>{const r=await fetch(path,{credentials:"same-origin"});if(!r.ok)throw Error("No se pudo recuperar el retrato.");return new File([await r.blob()],"retrato.webp",{type:"image/webp"});});}
 reuse.onclick=()=>useAsset("/assets/download/portrait.webp");reuseAlt.onclick=()=>useAsset("/assets/download/portrait-editorial.webp");
 save.onclick=()=>void run(async g=>{if(!loaded)return;const next=validateProfile(value());const r=await store.save(next,revision);if(!current(g))return;fill(r);status.textContent="Perfil guardado.";});
 paint();lock();return {reset,isBusy:()=>working||store.isBusy()};
}
