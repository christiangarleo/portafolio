/* CGA Portfolio Notifications — progressively enhanced, synchronized, non-interactive. */
(async function () {
  "use strict";
  if (window.CGAPortfolioNotifications) return;
  const core = window.CGANotificationCore;
  if (!core) return;

  const path = location.pathname.replace(/\/+$/, "") || "/";
  if (/^\/(?:video|mensaje|admin|descargar-qa)(?:\/|$)/.test(path)) return;

  const configUrl = "/theme/notifications.config.json";
  let response, config;
  const requestedAt = Date.now();
  try {
    response = await fetch(configUrl, {cache: "no-store"});
    if (!response.ok) return;
    config = await response.json();
  } catch (error) {
    console.warn("[CGA notices] Configuration unavailable.", error);
    return;
  }
  if (!config || config.enabled !== true || !Array.isArray(config.messages) || !config.messages.length) return;
  if (!core.validateGeography(config.geographyWeights)) {
    console.warn("[CGA notices] Invalid geography configuration.");
    return;
  }

  let offsets;
  try { offsets = core.buildWeek(config); }
  catch (error) { console.warn("[CGA notices] Invalid schedule.", error); return; }
  if (!offsets.length) return;

  const serverDate = Date.parse(response.headers.get("date") || "");
  const responseAge = Number(response.headers.get("age") || 0);
  let serverOffset = Number.isFinite(serverDate) && responseAge < 15
    ? (serverDate + (Number.isFinite(responseAge) ? responseAge * 1000 : 0)) - (requestedAt + Date.now()) / 2
    : 0;
  const now = () => Date.now() + serverOffset;
  const duration = Math.max(1000, Math.min(15000, Number(config.visibleSeconds || 3) * 1000));
  const language = () => document.documentElement.lang.toLowerCase().startsWith("en") ? "en" : "es";
  const localize = value => typeof value === "string" ? value :
    value && typeof value === "object" ? (value[language()] || value.es || value.en || "") : "";
  let timer = null, currentIndex = -1, notice = null, indexLabel = null, actionLabel = null;

  function excluded() {
    if (/^\/(?:video|mensaje|admin|descargar-qa)(?:\/|$)/.test(location.pathname)) return true;
    return !!document.querySelector("#emptySection.cgaRequestComplete");
  }

  function ensureNotice() {
    if (notice) return;
    notice = document.createElement("div");
    notice.className = "cgaPortfolioNotice";
    notice.setAttribute("aria-live", "off");
    notice.setAttribute("aria-hidden", "true");
    indexLabel = document.createElement("strong");
    actionLabel = document.createElement("span");
    notice.append(indexLabel, document.createTextNode(" "), actionLabel);
    document.body.append(notice);
  }

  function hide() {
    if (!notice) return;
    notice.classList.remove("is-visible");
    notice.setAttribute("aria-hidden", "true");
    currentIndex = -1;
  }

  function show(entry, index) {
    ensureNotice();
    const title = localize(entry.identity);
    const action = localize(entry.action);
    if (!title || !action) { hide(); return; }
    indexLabel.textContent = title;
    actionLabel.textContent = action;
    notice.classList.add("is-visible");
    notice.setAttribute("aria-hidden", "false");
    currentIndex = index;
  }

  function tick() {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (excluded()) { hide(); return; }
    const timestamp = now();
    const slot = core.resolveSlot(offsets, timestamp, duration);
    if (!slot) { hide(); return; }
    if (slot.visible) {
      if (currentIndex !== slot.index) {
        const entry = core.messageForIndex(config.messages, slot.index, config.seed);
        if (entry && entry.type === "informational") show(entry, slot.index);
        else hide();
      }
    } else hide();
    const wait = Math.min(300000, Math.max(40, Math.ceil(slot.nextAt - now())));
    timer = setTimeout(tick, wait);
  }

  function watchConfirmation() {
    const section = document.getElementById("emptySection");
    if (!section || typeof MutationObserver !== "function") return;
    const observer = new MutationObserver(tick);
    observer.observe(section, {attributes: true, attributeFilter: ["class"]});
  }

  function start() {
    if (!document.body) return;
    watchConfirmation();
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    window.addEventListener("pageshow", tick);
    window.CGAPortfolioNotifications = Object.freeze({refresh: tick, stop() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      hide();
    }});
    tick();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, {once: true});
  else start();
})();
