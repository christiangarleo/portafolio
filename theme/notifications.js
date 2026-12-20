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
  // Synthetic catalog may be scheduled only as explicitly labeled simulation.
  const eventToPreviewId = Object.freeze({
    CV_SOLICITADO:"cv_requested",
    CV_DESCARGADO:"cv_downloaded",
    PORTAFOLIO_EXPLORADO:"portfolio_explored",
    PERFIL_VISITADO:"professional_profile_viewed",
    VIDEO_REPRODUCIDO:"intro_video_played",
    CONTACTO_SOLICITADO:"contact_requested",
    LINKEDIN_ACCEDIDO:"linkedin_accessed",
    PORTAFOLIO_COMPARTIDO:"portfolio_shared",
    WHATSAPP_ENVIADO:"whatsapp_message_sent"
  });
  // Category titles and icons have one editorial authority: config.preview.examples.
  const previewCategories = new Map((previewSettings.examples || []).map(entry => [entry.id, entry]));
  const simulationEnabled = config.mode === "simulation";
  let catalogPreviews = [], simulationActions = [], simulationIdentities = [], simulationGeography = null;
  if (previewEnabled || simulationEnabled) {
    try {
      const result = await fetch("/theme/notifications.catalog.json", {cache:"no-store"});
      if (!result.ok) throw new Error("Catalog unavailable");
      const catalog = await result.json();
      if (catalog.policy?.syntheticSimulationOnly !== true ||
          catalog.policy?.publicSimulationRequiresLabel !== true ||
          catalog.policy?.publicEventsRequireEvidence !== true ||
          catalog.policy?.editorialApprovalIsNotEventVerification !== true ||
          !Array.isArray(catalog.examples) || !Array.isArray(catalog.actions) ||
          !Array.isArray(catalog.identities) || !Array.isArray(catalog.locations))
        throw new Error("Invalid preview catalog policy");
      const identities = new Map(catalog.identities.map(x => [x.id,x]));
      const locations = new Map(catalog.locations.map(x => [x.id,x]));
      const actions = new Map(catalog.actions.map(x => [x.id,x]));
      if (identities.size !== catalog.identities.length ||
          locations.size !== catalog.locations.length ||
          actions.size !== catalog.actions.length ||
          new Set(catalog.examples.map(x => x.id)).size !== catalog.examples.length)
        throw new Error("Duplicate catalog IDs");
      if (simulationEnabled) {
        simulationActions = catalog.actions.filter(action => eventToPreviewId[action.key] &&
          action.eventVerified === false && (action.subject === "PERSONAL" || action.subject === "ANONIMO") &&
          action.text?.es && action.text?.en);
        if (Object.keys(eventToPreviewId).some(key => !simulationActions.some(action => action.key === key)) ||
            !catalog.identities.length || !catalog.identities.every(person => person.synthetic === true && person.label))
          throw new Error("Incomplete synthetic simulation data");
        const weights = Object.fromEntries(catalog.geographyWeights
          .filter(entry => Number.isFinite(entry.quota))
          .map(entry => [entry.group, entry.quota]));
        const geographyCatalog = {};
        for (const place of catalog.locations) {
          if (!place?.group || !place?.label || !(place.weight > 0))
            throw new Error("Invalid simulation location");
          (geographyCatalog[place.group] ||= []).push({label:place.label,weight:place.weight});
        }
        if (!core.validateGeography(weights) || Object.keys(weights).some(group => !geographyCatalog[group]?.length))
          throw new Error("Invalid synthetic geography quotas");
        simulationIdentities = catalog.identities;
        simulationGeography = {seed:config.seed,geographyWeights:weights,geographyCatalog};
      }
      catalogPreviews = catalog.examples.flatMap(example => {
        const action = actions.get(example.actionId);
        const place = locations.get(example.locationId);
        const person = example.identityId ? identities.get(example.identityId) : null;
        const category = action && previewCategories.get(eventToPreviewId[action.key]);
        if (example.synthetic !== true || example.publish !== false ||
            !action || action.eventVerified !== false || action.subject === "INFORMATIVO" ||
            !place?.label || !category?.identity?.es || !category?.identity?.en || !category.icon ||
            !action.text?.es || !action.text?.en ||
            (action.subject === "PERSONAL" && (!person?.synthetic || !person.label)) ||
            (action.subject === "ANONIMO" && example.identityId !== null)) return [];
        const name = action.subject === "PERSONAL" ? person.label : null;
        const translated = (language) => {
          const source = action.text[language];
          if (!source) return "";
          const subject = name || (language === "en" ? "A visitor" : "Un visitante");
          return subject+" "+source.charAt(0).toLowerCase()+source.slice(1);
        };
        const locationParts = place.label.split(",").map(value => value.trim()).filter(Boolean);
        const conciseLocation = locationParts.length > 2
          ? locationParts[0]+", "+locationParts[locationParts.length-1] : place.label;
        return [{
          id:example.id,
          icon:category.icon,
          identity:category.identity,
          action:{es:translated("es"),en:translated("en")},
          place:conciseLocation,
          simulated:true
        }];
      });
    } catch (error) {
      console.warn("[CGA notices] Preview catalog unavailable.", error);
    }
  }
  const simulationOrder = simulationActions.length >= 2 ? core.buildMessageSequence(simulationActions, offsets.length, config.seed) : [];
  let verifiedEvents = [];
  const seenEvents = new Set();
  async function refreshVerifiedEvents() {
    if (previewEnabled || simulationEnabled) return;
    try {
      const result = await fetch("https://gprhevdotoykofrxbufv.supabase.co/rest/v1/portfolio_verified_notices?select=id,type,occurred_at,verified&order=occurred_at.desc&limit=100", {cache:"no-store", signal:AbortSignal.timeout(8000), headers:{apikey:"sb_publishable_vTBBhrnC-kevNf9AJeZiyw_zGG4AB_I"}});
      if (!result.ok) throw new Error("Feed unavailable");
      const rows = await result.json();
      if (!Array.isArray(rows)) throw new Error("Invalid feed rows");
      const feed = {version:1, events:rows.map(row => ({id:row.id,type:row.type,verified:row.verified,occurredAt:Date.parse(row.occurred_at)}))};
      if (feed.version !== 1 || !Array.isArray(feed.events)) throw new Error("Invalid feed");
      verifiedEvents = feed.events.filter(e => e && e.verified === true &&
        typeof e.id === "string" && /^[a-zA-Z0-9_-]{16,80}$/.test(e.id) &&
        previewCategories.has(e.type) && Number.isFinite(e.occurredAt) &&
        e.occurredAt <= now() - 300000 && e.occurredAt >= now() - 86400000);
    } catch (_) { verifiedEvents = []; if (!previewEnabled) hide(true); }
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
    actionNode.title = action;
    metaNode.textContent = localize(entry.meta) || (lang() === "en" ? "Information · No live activity" : "Información · Sin actividad en vivo");
    metaNode.title = metaNode.textContent;
    iconNode.replaceChildren();
    const approvedIcons = new Set(["request","cv","portfolio","profile","video","contact","linkedin","share","whatsapp"]);
    if (approvedIcons.has(entry.icon)) {
      const img = document.createElement("img");
      img.src = "/theme/notification-icons/"+entry.icon+".webp";
      img.alt = "";
      img.className = "cgaNoticeArtwork";
      img.decoding = "async";
      iconNode.append(img);
    }
    iconNode.dataset.icon = entry.icon || "info";
    notice.hidden = false;
    notice.dataset.preview = isPreview ? "true" : "false";
    notice.dataset.simulated = entry.simulated === true ? "true" : "false";
    notice.classList.add("is-visible");
    notice.setAttribute("aria-hidden","false");
    currentIndex = index;
  }

  function showPreview(index) {
    if (!previewEnabled || stopped || excluded() || !Number.isSafeInteger(index) || index < 0) return false;
    // Only show synthetic samples with an explicit simulation notice.
    if (!catalogPreviews.length) return false;
    const entry = catalogPreviews[index % catalogPreviews.length];
    const compact = typeof matchMedia === "function" && matchMedia("(max-width:600px) and (orientation:portrait)").matches;
    const disclaimer = compact ? (lang() === "en" ? "Simulated" : "Simulada") :
      (lang() === "en" ? "Preview · simulated" : "Vista previa · simulada");
    previewIndex = index;
    previewUntil = now() + Math.max(3000, Math.min(20000, Number(previewSettings.durationSeconds || 8)*1000));
    show({...entry,meta:disclaimer+" · "+entry.place}, -2, true);
    schedule();
    return true;
  }

  function tick() {
    if (stopped) return;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (excluded()) {previewUntil=0;hide(true);return;}
    if (previewEnabled && !catalogPreviews.length) {hide(true);return;}
    if (now() < previewUntil) {
      // Preview and scheduled simulation are explicitly labeled.
      if (currentIndex !== -2) showPreview(previewIndex);
      else schedule();
      return;
    }
    if (previewEnabled) {
      if (previewUntil) {previewUntil=0;hide(true);}
      if (previewIndex < catalogPreviews.length - 1) showPreview(previewIndex + 1);
      return;
    }
    const slot = core.resolveSlot(offsets, now(), duration);
    if (!slot) {hide(true);return;}
    if (simulationEnabled) {
      if (slot.visible && simulationOrder.length && currentIndex !== slot.index) {
        const action = simulationActions[simulationOrder[slot.index]];
        const category = previewCategories.get(eventToPreviewId[action.key]);
        const person = action.subject === "PERSONAL"
          ? core.messageForIndex(simulationIdentities,slot.index * 73,config.seed) : null;
        const place = core.sampleGeography(simulationGeography,slot.index)?.label;
        if (!category || !place || (action.subject === "PERSONAL" && !person)) {
          hide(true); schedule(slot.nextAt); return;
        }
        const translate = language => {
          const source = action.text[language];
          const subject = person?.label || (language === "en" ? "A visitor" : "Un visitante");
          return subject+" "+source.charAt(0).toLowerCase()+source.slice(1);
        };
        const parts = place.split(",").map(value=>value.trim()).filter(Boolean);
        const concisePlace = parts.length > 2 ? parts[0]+", "+parts[parts.length-1] : place;
        const disclaimer = lang() === "en" ? "Location" : "Ubicación";
        show({identity:category.identity,icon:category.icon,
          action:{es:translate("es"),en:translate("en")},
          meta:disclaimer+" · "+concisePlace,simulated:true},slot.index,false);
      } else if (!slot.visible || !simulationOrder.length) hide(true);
      schedule(slot.nextAt);
      return;
    }
    if (slot.visible) {
      if (currentIndex !== slot.index) {
        const event = verifiedEvents.find(e => !seenEvents.has(e.id) && e.occurredAt >= now()-86400000);
        if (event) {
          const category = previewCategories.get(event.type);
          seenEvents.add(event.id);
          show({identity:category.identity,icon:category.icon,
            action:{es:"Actividad verificada de un visitante",en:"Verified visitor activity"},
            meta:{es:"En las últimas 24 horas",en:"Within the last 24 hours"}},slot.index,false);
        } else hide(true);
      }
    } else hide(false);
    schedule(slot.nextAt);
  }

  function schedule(nextAt) {
    if (timer !== null) clearTimeout(timer);
    if (stopped || excluded()) return;
    const next = previewEnabled ? previewUntil :
      (nextAt === undefined ? core.resolveSlot(offsets,now(),duration).nextAt : nextAt);
    const wait = Math.min(300000,Math.max(40,Math.ceil(next-now())));
    timer = setTimeout(tick,wait);
  }

  async function resynchronize() {
    if (stopped || synchronizing || document.visibilityState === "hidden") return;
    synchronizing=true;
    await refreshVerifiedEvents();
    const sentDate=Date.now(),sentPerf=performance.now();
    try {
      const result = await fetch(configUrl,{method:"HEAD",cache:"no-store"});
      const receivedDate=Date.now(),receivedPerf=performance.now();
      if (result.ok) {
        const sample=core.clockSample(result.headers.get("date"),result.headers.get("age"),
          sentDate,receivedDate,sentPerf,receivedPerf);
        if (sample) {clock=sample;clockSource="HTTP Date";}
      }
    } catch (error) {
      // Keep last known monotonic clock if the network is temporarily unavailable.
    } finally {synchronizing=false;tick();}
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
      previewByIcon(icon) {
        if (!previewEnabled || typeof icon !== "string") return false;
        const index = catalogPreviews.findIndex(x => x.icon === icon);
        return index >= 0 ? showPreview(index) : false;
      },
      previewCount:() => previewEnabled ? catalogPreviews.length : 0,
      status:() => ({clockSource,uncertaintyMs:clock.uncertaintyMs,weekSlots:offsets.length,
        currentIndex,previewEnabled,simulationEnabled,simulationRecords:simulationActions.length,stopped}),
      stop() {
        stopped=true;
        if(timer!==null) clearTimeout(timer);
        if(syncTimer!==null) clearInterval(syncTimer);
        if(observer) observer.disconnect();
        hide(true);
      }
    });
    if (previewEnabled) showPreview(0);
    else refreshVerifiedEvents().then(tick);
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded",start,{once:true});
  else start();
})();
