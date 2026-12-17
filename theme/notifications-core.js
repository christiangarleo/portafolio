/* CGA Portfolio Notifications — deterministic schedule, no browser dependencies. */
(function (root) {
  "use strict";
  const HOUR = 3600000;
  const DAY = 24 * HOUR;
  const WEEK = 7 * DAY;
  const LIMA_OFFSET = 5 * HOUR;

  function mondayAtMidnightLima(epochMs) {
    if (!Number.isFinite(epochMs)) throw new TypeError("epochMs must be finite");
    const local = new Date(epochMs - LIMA_OFFSET);
    const weekday = (local.getUTCDay() + 6) % 7;
    return Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - weekday) + LIMA_OFFSET;
  }

  function randomGenerator(seed) {
    let state = (Number(seed) >>> 0) || 0x6d2b79f5;
    return function () {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return (state >>> 0) / 4294967296;
    };
  }

  function timeToSeconds(value) {
    if (typeof value !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value))
      throw new TypeError("Invalid HH:MM time: " + value);
    const parts = value.split(":").map(Number);
    return parts[0] * 3600 + parts[1] * 60;
  }

  function buildWeek(config) {
    const interval = config.intervalSeconds || {};
    const min = interval.min;
    const max = interval.max;
    if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max < min || max > 3600)
      throw new TypeError("Invalid notification interval");
    const active = config.activeHours || {};
    const start = timeToSeconds(active.start);
    let stop = timeToSeconds(active.end);
    if (stop === 0) stop = 86400;
    if (stop <= start) throw new TypeError("Active hours must end after start");
    const random = randomGenerator(config.seed);
    const offsets = [];
    for (let day = 0; day < 7; day++) {
      let second = start;
      while (true) {
        second += min + Math.floor(random() * (max - min + 1));
        if (second >= stop) break;
        offsets.push((day * 86400 + second) * 1000);
      }
    }
    return offsets;
  }

  function resolveSlot(offsets, epochMs, durationMs) {
    if (!Array.isArray(offsets) || !offsets.length) return null;
    if (!Number.isFinite(durationMs) || durationMs <= 0) throw new TypeError("Invalid duration");
    const start = mondayAtMidnightLima(epochMs);
    const elapsed = epochMs - start;
    let lo = 0, hi = offsets.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (offsets[mid] <= elapsed) lo = mid + 1;
      else hi = mid;
    }
    const previousIndex = lo - 1;
    if (previousIndex >= 0 && elapsed < offsets[previousIndex] + durationMs) {
      return {visible: true, index: previousIndex, at: start + offsets[previousIndex],
        nextAt: start + offsets[previousIndex] + durationMs};
    }
    return {visible: false, index: lo, at: null,
      nextAt: lo < offsets.length ? start + offsets[lo] : start + WEEK + offsets[0]};
  }

  function messageForIndex(messages, index, seed) {
    if (!Array.isArray(messages) || !messages.length) return null;
    const first = (Number(seed) >>> 0) % messages.length;
    return messages[(first + index) % messages.length];
  }

  function validateGeography(weights) {
    if (!weights || typeof weights !== "object") return false;
    const values = Object.values(weights);
    return values.length > 0 && values.every(x => typeof x === "number" && x >= 0 && Number.isFinite(x))
      && Math.abs(values.reduce((a, b) => a + b, 0) - 100) < 0.00001;
  }

  const api = Object.freeze({mondayAtMidnightLima, buildWeek, resolveSlot, messageForIndex, validateGeography});
  if (typeof module === "object" && module.exports) module.exports = api;
  root.CGANotificationCore = api;
})(typeof globalThis === "object" ? globalThis : this);
