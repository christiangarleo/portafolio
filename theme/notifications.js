/* CGA Portfolio Notifications — global deterministic clock, accessible read-only UI. */
(async function () {
  "use strict";
  if (window.CGAPortfolioNotifications) return;
  const core = window.CGANotificationCore;
  if (!core) return;
  const permanentExclusion = /^\/(?:video|mensaje|admin|descargar-qa)(?:\/|$)/;
  if (permanentExclusion.test(location.pathname)) return;

  // Capture URL parameters before other page scripts sanitize the address bar.
  const initialQuery = new URLSearchParams(location.search);
  const configUrl = "/theme/notifications.config.json";
  const requestDate = Date.now(), requestPerf = performance.now();
  let response, config;
  try {
    response = await fetch(configUrl, {cache:"no-store"});
    if (!response.ok) return;
    config = await response.json();
  } catch (error) {
    console.warn("[CGA notices] Configuration unavailable.", error);
    return;
  }
  if (!config || config.enabled !== true || !Array.isArray(config.messages) || config.messages.length < 2) return;
  if (config.messages.some(m => m.type !== "informational")) {
    console.warn("[CGA notices] Only informational public messages are currently supported.");
    return;
  }
  if (!core.validateGeography(config.geographyWeights)) return;
  let offsets, messageOrder;
  try {
    offsets = core.buildWeek(config);
    messageOrder = core.buildMessageSequence(config.messages, offsets.length, config.seed);
  } catch (error) {
    console.warn("[CGA notices] Invalid configuration.", error);
    return;
  }
  if (!offsets.length) return;

  const responseDate = Date.now(), responsePerf = performance.now();
  const initial = core.clockSample(response.headers.get("date"), response.headers.get("age"),
    requestDate, responseDate, requestPerf, responsePerf);
  let clock = initial || {epochMs:(requestDate+responseDate)/2, performanceMs:(requestPerf+responsePerf)/2,
    uncertaintyMs:null, offsetMs:0};
  let clockSource = initial ? "HTTP Date" : "device fallback";
  const now = () => clock.epochMs + (performance.now() - clock.performanceMs);
  const duration = Math.max(1000, Math.min(15000, Number(config.visibleSeconds || 3)*1000));
  const lang = () => (document.documentElement.lang || "es").toLowerCase().startsWith("en") ? "en" : "es";
  const localize = value => typeof value === "string" ? value :
    value && typeof value === "object" ? (value[lang()] || value.es || value.en || "") : "";

  const previewSettings = config.preview || {};
  const previewEnabled = previewSettings.enabled === true &&
    initialQuery.get(previewSettings.queryParameter || "cgaNoticesPreview") === "1";
  // Editorial catalog is fetched only for explicitly requested simulated previews.
  let catalogPreviews = [];
  if (previewEnabled) {
    try {
      const result = await fetch("/theme/notifications.catalog.json", {cache:"no-store"});
      if (!result.ok) throw new Error("Catalog unavailable");
      const catalog = await result.json();
      if (catalog.policy?.syntheticPreviewOnly !== true) throw new Error("Invalid catalog policy");
      const identities = new Map(catalog.identities.map(x => [x.id,x]));
      const locations = new Map(catalog.locations.map(x => [x.id,x]));
      const actions = new Map(catalog.actions.map(x => [x.id,x]));
      const types = {CV_SOLICITADO:0,CV_DESCARGADO:1,PORTAFOLIO_EXPLORADO:2,PERFIL_VISITADO:3,VIDEO_REPRODUCIDO:4,CONTACTO_SOLICITADO:5,LINKEDIN_ACCEDIDO:6,PORTAFOLIO_COMPARTIDO:7,WHATSAPP_ENVIADO:8};
      catalogPreviews = catalog.examples.flatMap(example => {
        const action = actions.get(example.actionId), place = locations.get(example.locationId);
        const person = identities.get(example.identityId);
        if (example.synthetic !== true || example.publish !== false || !action || action.eventVerified !== false || !place) return [];
        const base = previewSettings.examples?.[types[action.key]];
        if (!base || !action.text?.es || !action.text?.en) return [];
        const subject = action.subject === "PERSONAL" && person?.synthetic === true ? person.label : null;
        return [{...base, place:place.label, action:{
          es:(subject || "Un visitante")+" "+action.text.es.charAt(0).toLowerCase()+action.text.es.slice(1),
          en:(subject || "A visitor")+" "+action.text.en.charAt(0).toLowerCase()+action.text.en.slice(1)
        }}];
      });
    } catch (error) {
      console.warn("[CGA notices] Preview catalog unavailable.", error);
    }
  }
  let previewUntil = 0, previewIndex = 0;
  let timer = null, syncTimer = null, synchronizing = false, stopped = false;
  let currentIndex = -1, notice = null, titleNode = null, actionNode = null, metaNode = null, iconNode = null, observer = null;

  function excluded() {
    if (permanentExclusion.test(location.pathname)) return true;
    const paths = (config.exclusions && config.exclusions.paths) || [];
    if (paths.some(p => typeof p === "string" && (location.pathname === p || location.pathname.startsWith(p.endsWith("/") ? p : p+"/")))) return true;
    const marker = (config.exclusions && config.exclusions.companyConfirmationClass) || "cgaRequestComplete";
    const section = document.getElementById("emptySection");
    return !!(section && section.classList.contains(marker));
  }

  function ensureNotice() {
    if (notice) return;
    notice = document.createElement("div");
    notice.className = "cgaPortfolioNotice";
    notice.hidden = true;
    notice.setAttribute("aria-live","off");
    notice.setAttribute("aria-hidden","true");
    titleNode = document.createElement("strong");
    actionNode = document.createElement("span");
    iconNode = document.createElement("span");
    iconNode.className = "cgaNoticeIcon";
    iconNode.setAttribute("aria-hidden","true");
    const copy = document.createElement("div");
    copy.className = "cgaNoticeCopy";
    metaNode = document.createElement("small");
    copy.append(titleNode, actionNode, metaNode);
    notice.append(iconNode, copy);
    document.body.append(notice);
  }

  function hide(immediate) {
    if (!notice) return;
    notice.classList.remove("is-visible");
    notice.setAttribute("aria-hidden","true");
    if (immediate) notice.hidden = true;
    currentIndex = -1;
  }

  function show(entry, index, isPreview) {
    const title = localize(entry.identity);
    const action = localize(entry.action);
    if (!title || !action) {hide(true); return;}
    ensureNotice();
    titleNode.textContent = title;
    actionNode.textContent = action;
    metaNode.textContent = localize(entry.meta) || (lang() === "en" ? "Professional portfolio" : "Portafolio profesional");
    iconNode.replaceChildren();
    if (entry.icon === "portfolio" || entry.icon === "video") {
      const img = document.createElement("img");
      img.src = entry.icon === "video" ? "/assets/og/og-video.png" : "/assets/og/og-portafolio.png";
      img.alt = "";
      iconNode.append(img);
    } else {
      const symbols = {request:"✉",cv:"▤",contact:"+",linkedin:"in",share:"➤",whatsapp:"☎"};
      iconNode.textContent = symbols[entry.icon] || "◆";
    }
    iconNode.dataset.icon = entry.icon || "info";
    notice.hidden = false;
    notice.dataset.preview = isPreview ? "true" : "false";
    notice.classList.add("is-visible");
    notice.setAttribute("aria-hidden","false");
    currentIndex = index;
  }

  function showPreview(index) {
    if (!previewEnabled || stopped || excluded() || !Number.isSafeInteger(index) || index < 0) return false;
    const sampled = core.sampleGeography(config, index);
    const place = index === 0 ? "Miraflores, Perú" : sampled ? sampled.label : "Lima, Perú";
    const prefix = localize(previewSettings.disclaimer) || (lang() === "en" ? "Preview" : "Vista previa");

    previewIndex = index;
    previewUntil = now() + Math.max(3000, Math.min(20000, Number(previewSettings.durationSeconds || 8)*1000));
    const entries = [...(previewSettings.examples || []), ...catalogPreviews];
    if (!entries.length) return false;
    const entry = entries[((index % entries.length) + entries.length) % entries.length];
    if (!entry) return false;
    show({...entry, meta:(entry.place || place)+" · "+prefix+" ("+(lang()==="en"?"simulated":"simulada")+")"}, -2, true);
    schedule();
    return true;
  }

  function tick() {
    if (stopped) return;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (excluded()) {previewUntil=0;hide(true);return;}
    if (previewEnabled && now() < previewUntil) {
      // The preview is explicitly labeled as simulated; synthetic identities never enter public scheduling.
      if (currentIndex !== -2) showPreview(previewIndex);
      else schedule();
      return;
    }
    if (previewEnabled && previewUntil) {previewUntil=0;hide(true);}
    const slot = core.resolveSlot(offsets, now(), duration);
    if (!slot) {hide(true);return;}
    if (slot.visible) {
      if (currentIndex !== slot.index) {
        const entry = config.messages[messageOrder[slot.index]];
        if (entry && entry.type === "informational") show(entry,slot.index,false);
        else hide(true);
      }
    } else hide(false);
    schedule(slot.nextAt);
  }

  function schedule(nextAt) {
    if (timer !== null) clearTimeout(timer);
    if (stopped || excluded()) return;
    const next = previewEnabled && previewUntil > now() ? previewUntil :
      (nextAt === undefined ? core.resolveSlot(offsets,now(),duration).nextAt : nextAt);
    const wait = Math.min(300000,Math.max(40,Math.ceil(next-now())));
    timer = setTimeout(tick,wait);
  }

  async function resynchronize() {
    if (stopped || synchronizing || document.visibilityState === "hidden") return;
    synchronizing=true;
    const sentDate=Date.now(),sentPerf=performance.now();
    try {
      const result = await fetch(configUrl,{method:"HEAD",cache:"no-store"});
      const receivedDate=Date.now(),receivedPerf=performance.now();
      if (result.ok) {
        const sample=core.clockSample(result.headers.get("date"),result.headers.get("age"),
          sentDate,receivedDate,sentPerf,receivedPerf);
        if (sample) {clock=sample;clockSource="HTTP Date";tick();}
      }
    } catch (error) {
      // Keep last known monotonic clock if the network is temporarily unavailable.
    } finally {synchronizing=false;}
  }

  function start() {
    if (!document.body) return;
    const section=document.getElementById("emptySection");
    if (section && typeof MutationObserver === "function") {
      observer=new MutationObserver(tick);
      observer.observe(section,{attributes:true,attributeFilter:["class"]});
    }
    document.addEventListener("visibilitychange",() => {
      if (document.visibilityState === "visible") {tick();resynchronize();}
      else hide(true);
    });
    window.addEventListener("focus",() => {tick();resynchronize();});
    window.addEventListener("pageshow",tick);
    const every=Math.max(60000,Number(config.synchronization?.resyncSeconds || 120)*1000);
    syncTimer=setInterval(resynchronize,every);
    window.CGAPortfolioNotifications=Object.freeze({
      refresh:tick,
      preview:showPreview,
      status:() => ({clockSource,uncertaintyMs:clock.uncertaintyMs,weekSlots:offsets.length,
        currentIndex,previewEnabled,stopped}),
      stop() {
        stopped=true;
        if(timer!==null) clearTimeout(timer);
        if(syncTimer!==null) clearInterval(syncTimer);
        if(observer) observer.disconnect();
        hide(true);
      }
    });
    if (previewEnabled) showPreview(0);
    else tick();
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded",start,{once:true});
  else start();
})();
