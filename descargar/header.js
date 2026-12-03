/* Download page: shared appearance preference and home plaque interaction snapshot. */
(()=>{let mode="system";try{mode=localStorage.getItem("cga-appearance")||"system";}catch{}
const dark=mode==="dark"||(mode!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);
document.documentElement.dataset.theme=dark?"dark":"light";document.documentElement.style.colorScheme=dark?"dark":"light";})();
document.addEventListener("DOMContentLoaded",()=>{
(() => {
  "use strict";
  const plaque=document.getElementById("homeNamePlaque");
  const button=document.getElementById("homePlaqueButton");
  const hint=document.getElementById("homePlaqueHint");
  const email=plaque.querySelector(".homePlaqueEmail").textContent.trim();
  const fine=matchMedia("(hover:hover) and (pointer:fine)");
  const en=document.documentElement.lang.toLowerCase().startsWith("en");
  const labels=en?{hover:"Hover to reveal address",tap:"Tap to reveal address",copy:"Click to copy",tapCopy:"Tap to copy",copied:"Address copied",error:"Copy from the footer",aria:"Christian Gabriel Arleo — copy email address"}:{hover:"Pasá el cursor para ver el correo",tap:"Tocá para ver el correo",copy:"Hacé clic para copiar",tapCopy:"Tocá para copiar",copied:"Correo copiado",error:"Copiá el correo desde el pie",aria:"Christian Gabriel Arleo — copiar correo electrónico"};
  let pointer="",timer=0,busy=false;
  button.setAttribute("aria-label",labels.aria);
  function reset(){
    clearTimeout(timer);
    delete plaque.dataset.revealed;
    delete plaque.dataset.copied;
    hint.textContent=fine.matches?labels.hover:labels.tap;
  }
  function reveal(touch=false){
    plaque.dataset.revealed="true";
    if(plaque.dataset.copied!=="true")hint.textContent=touch?labels.tapCopy:labels.copy;
  }
  async function copy(){
    try{
      if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(email);return true;}
    }catch{}
    const field=document.createElement("textarea");
    field.value=email;field.readOnly=true;
    field.style.cssText="position:fixed;left:0;top:0;opacity:0;pointer-events:none;";
    document.body.append(field);field.select();field.setSelectionRange(0,email.length);
    let copied=false;
    try{copied=document.execCommand("copy");}catch{}
    field.remove();
    button.focus({preventScroll:true});
    return copied;
  }
  button.addEventListener("pointerdown",event=>{pointer=event.pointerType;});
  button.addEventListener("pointerenter",event=>{if(event.pointerType==="mouse"&&fine.matches)reveal();});
  button.addEventListener("pointerleave",()=>{if(fine.matches&&!button.matches(":focus-visible")&&!busy&&plaque.dataset.copied!=="true")reset();});
  button.addEventListener("focus",()=>{if(button.matches(":focus-visible"))reveal();});
  button.addEventListener("blur",()=>{if(pointer!=="touch"&&pointer!=="pen"&&!button.matches(":hover")&&!busy&&plaque.dataset.copied!=="true")reset();});
  button.addEventListener("click",async event=>{
    const touch=event.detail!==0&&(pointer==="touch"||pointer==="pen"||!fine.matches);
    if(touch&&plaque.dataset.revealed!=="true"){reveal(true);return;}
    if(busy)return;
    reveal(touch);busy=true;clearTimeout(timer);
    let ok=false;
    try{ok=await copy();}finally{busy=false;}
    if(ok){
      plaque.dataset.copied="true";hint.textContent=labels.copied;
      timer=setTimeout(()=>{delete plaque.dataset.copied;if(button.matches(":focus-visible")||(fine.matches&&button.matches(":hover")))reveal();else reset();},1800);
    }else{
      delete plaque.dataset.copied;hint.textContent=labels.error;
    }
  });
  document.addEventListener("pointerdown",event=>{if(!plaque.contains(event.target)&&!busy)reset();});
  reset();
})();

},{once:true});
