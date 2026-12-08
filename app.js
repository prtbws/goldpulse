const TROY_OUNCE_IN_GRAMS = 31.1034768;
const OIL_CACHE_KEY = "live_price_oil_cache_v2";
const SETTINGS_KEY = "live_price_bhopal_settings_v1";
const OIL_CACHE_TTL_MS = 15 * 60 * 1000;

const DEFAULT_SETTINGS = {
  dutyPct: 6.0,
  gstPct: 3.0,
  premiumPer10g: 0,
  unitGrams: 10,
};

const state = {
  goldUsdPerOz: null,
  prevGoldUsdPerOz: null,
  goldSource: null,

  // Dedicated India 24K/22K spot per gram in INR (from goldprice.dev)
  indiaSpot24kPerGram: null,
  indiaSpot22kPerGram: null,
  bhopalSource: null,

  usdInr: null,
  prevUsdInr: null,
  fxRates: null,
  fxSource: null,
  fxUpdated: null,

  dxy: null,
  prevDxy: null,

  oilUsd: null,
  oilChange24hPct: null,
  oilName: "WTI Crude Oil (1 Barrel)",
  oilSource: null,

  settings: loadSettings(),
};

const els = {
  statusDot: document.getElementById("statusDot"),
  statusText: document.getElementById("statusText"),
  refreshBtn: document.getElementById("refreshBtn"),
  toggleSettingsBtn: document.getElementById("toggleSettingsBtn"),
  settingsPanel: document.getElementById("settingsPanel"),
  dutyInput: document.getElementById("dutyInput"),
  gstInput: document.getElementById("gstInput"),
  premiumInput: document.getElementById("premiumInput"),
  unitSelect: document.getElementById("unitSelect"),
  resetSettingsBtn: document.getElementById("resetSettingsBtn"),

  goldUsdPrice: document.getElementById("goldUsdPrice"),
  goldChange: document.getElementById("goldChange"),
  goldSource: document.getElementById("goldSource"),
  goldInrEquiv: document.getElementById("goldInrEquiv"),

  oilTitle: document.getElementById("oilTitle"),
  oilUsdPrice: document.getElementById("oilUsdPrice"),
  oilChange: document.getElementById("oilChange"),
  oilSource: document.getElementById("oilSource"),
  oilInrEquiv: document.getElementById("oilInrEquiv"),

  dxyValue: document.getElementById("dxyValue"),
  dxyChange: document.getElementById("dxyChange"),
  dxySource: document.getElementById("dxySource"),
  dxyNote: document.getElementById("dxyNote"),

  usdInrPrice: document.getElementById("usdInrPrice"),
  fxChange: document.getElementById("fxChange"),
  fxSource: document.getElementById("fxSource"),
  fxUpdated: document.getElementById("fxUpdated"),

  bhopalSource: document.getElementById("bhopalSource"),
  bhopalUnitBadge: document.getElementById("bhopalUnitBadge"),
  bhopal24kPrice: document.getElementById("bhopal24kPrice"),
  bhopal24kChange: document.getElementById("bhopal24kChange"),
  bhopal24kPerGram: document.getElementById("bhopal24kPerGram"),
  bhopal22kPrice: document.getElementById("bhopal22kPrice"),
  bhopal22kChange: document.getElementById("bhopal22kChange"),
  bhopal22kPerGram: document.getElementById("bhopal22kPerGram"),
  bhopalBreakdown: document.getElementById("bhopalBreakdown"),

  lastSyncTime: document.getElementById("lastSyncTime"),
};

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  } catch {
    // ignore storage errors
  }
}

function syncSettingsUI() {
  els.dutyInput.value = state.settings.dutyPct;
  els.gstInput.value = state.settings.gstPct;
  els.premiumInput.value = state.settings.premiumPer10g;
  els.unitSelect.value = String(state.settings.unitGrams);
}

function formatUSD(val, decimals = 2) {
  if (val == null || Number.isNaN(val)) return "$--";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(val);
}

function formatINR(val, decimals = 0) {
  if (val == null || Number.isNaN(val)) return "₹--";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(val);
}

function formatDateYMD(daysAgo = 0) {
  const d = new Date(Date.now() - daysAgo * 86400 * 1000);
  return d.toISOString().slice(0, 10);
}

function setPriceText(el, nextText) {
  if (el.textContent !== nextText) {
    el.textContent = nextText;
    el.classList.remove("price-updated");
    void el.offsetWidth;
    el.classList.add("price-updated");
  }
}

function renderChangeBadge(el, current, previous, formatter, decimals = 2) {
  if (current == null || previous == null || previous === 0) {
    el.textContent = "24h: --";
    el.className = "change neutral";
    return;
  }
  const diff = current - previous;
  const pct = (diff / previous) * 100;
  const sign = diff > 0 ? "+" : diff < 0 ? "-" : "";
  const absDiff = Math.abs(diff);
  const absPct = Math.abs(pct).toFixed(2);
  const arrow = diff > 0 ? "▲" : diff < 0 ? "▼" : "•";

  el.textContent = `${arrow} ${sign}${formatter(absDiff, decimals)} (${sign}${absPct}%)`;
  el.className = `change ${diff > 0 ? "up" : diff < 0 ? "down" : "neutral"}`;
}

function renderChangeFromPct(el, current, pctChange, formatter, decimals = 2) {
  if (current == null || pctChange == null || Number.isNaN(pctChange)) {
    el.textContent = "24h: --";
    el.className = "change neutral";
    return;
  }
  const prev = current / (1 + pctChange / 100);
  renderChangeBadge(el, current, prev, formatter, decimals);
}

async function fetchJson(url, timeoutMs = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function computeDxy(rates) {
  const { EUR, JPY, GBP, CAD, SEK, CHF } = rates || {};
  if (!EUR || !JPY || !GBP || !CAD || !SEK || !CHF) return null;

  const eurusd = 1 / EUR;
  const gbpusd = 1 / GBP;

  return (
    50.14348112 *
    Math.pow(eurusd, -0.576) *
    Math.pow(JPY, 0.136) *
    Math.pow(gbpusd, -0.119) *
    Math.pow(CAD, 0.091) *
    Math.pow(SEK, 0.042) *
    Math.pow(CHF, 0.036)
  );
}

async function fetchFxAndDxy() {
  let latestOk = false;

  try {
    const data = await fetchJson("https://open.er-api.com/v6/latest/USD");
    if (data && data.rates && data.rates.INR) {
      state.fxRates = data.rates;
      state.usdInr = Number(data.rates.INR);
      state.fxSource = "open.er-api.com";
      state.fxUpdated = data.time_last_update_utc
        ? new Date(data.time_last_update_utc).toLocaleDateString()
        : "Today";
      state.dxy = computeDxy(data.rates);
      latestOk = true;
    }
  } catch (err) {
    console.warn("Primary FX API failed:", err);
  }

  try {
    const start = formatDateYMD(7);
    const hist = await fetchJson(
      `https://api.frankfurter.dev/v1/${start}..?base=USD&symbols=INR,EUR,JPY,GBP,CAD,SEK,CHF`
    );
    if (hist && hist.rates) {
      const dates = Object.keys(hist.rates).sort();
      if (dates.length > 0) {
        const lastDate = dates[dates.length - 1];
        const prevDate = dates.length >= 2 ? dates[dates.length - 2] : lastDate;
        const lastRates = hist.rates[lastDate];
        const prevRates = hist.rates[prevDate];

        if (!latestOk && lastRates && lastRates.INR) {
          state.fxRates = lastRates;
          state.usdInr = Number(lastRates.INR);
          state.fxSource = "frankfurter.dev";
          state.fxUpdated = lastDate;
          state.dxy = computeDxy(lastRates);
          latestOk = true;
        }

        if (prevRates && prevRates.INR) {
          state.prevUsdInr = Number(prevRates.INR);
          state.prevDxy = computeDxy(prevRates);
        }
      }
    }
  } catch (err) {
    console.warn("Frankfurter history failed:", err);
  }

  return latestOk;
}

/**
 * Dedicated India 24K & 22K INR gold API (goldprice.dev), with fallback to XAU/USD * USD/INR.
 */
async function fetchIndiaGoldInr() {
  try {
    const data = await fetchJson("https://api.goldprice.dev/v1/carat?currency=INR");
    const p24 = Number(data?.price_gram_24k);
    const p22 = Number(data?.price_gram_22k);
    if (p24 > 0 && p22 > 0) {
      state.indiaSpot24kPerGram = p24;
      state.indiaSpot22kPerGram = p22;
      state.bhopalSource = "goldprice.dev";
      return true;
    }
  } catch (err) {
    console.warn("goldprice.dev INR failed, using XAU*USD/INR fallback:", err);
  }
  state.bhopalSource = "XAU + FX fallback";
  return false;
}

async function fetchGoldUsd() {
  let latestOk = false;

  try {
    const data = await fetchJson("https://api.gold-api.com/price/XAU");
    if (data && typeof data.price === "number") {
      state.goldUsdPerOz = data.price;
      state.goldSource = "gold-api.com";
      latestOk = true;
    }
  } catch (err) {
    console.warn("gold-api.com failed:", err);
  }

  if (!latestOk) {
    try {
      const data = await fetchJson("https://xaus.com/api/v1/spot?compact=1");
      if (data && typeof data.spot_usd_oz === "number") {
        state.goldUsdPerOz = data.spot_usd_oz;
        state.goldSource = "xaus.com";
        latestOk = true;
      }
    } catch (err) {
      console.warn("xaus.com failed:", err);
    }
  }

  if (!latestOk) {
    try {
      const data = await fetchJson(
        "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/xau.json"
      );
      if (data && data.xau && typeof data.xau.usd === "number") {
        state.goldUsdPerOz = data.xau.usd;
        state.goldSource = "currency-api";
        latestOk = true;
      }
    } catch (err) {
      console.warn("currency-api XAU fallback failed:", err);
    }
  }

  for (const daysAgo of [1, 2]) {
    try {
      const ymd = formatDateYMD(daysAgo);
      const prevData = await fetchJson(
        `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${ymd}/v1/currencies/xau.json`
      );
      if (prevData && prevData.xau && typeof prevData.xau.usd === "number") {
        state.prevGoldUsdPerOz = prevData.xau.usd;
        break;
      }
    } catch {
      // try previous day
    }
  }

  return latestOk;
}

async function fetchCrudeOil(force = false) {
  if (!force) {
    try {
      const cachedRaw = localStorage.getItem(OIL_CACHE_KEY);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        if (Date.now() - cached.savedAt < OIL_CACHE_TTL_MS && cached.price) {
          state.oilUsd = cached.price;
          state.oilChange24hPct = cached.change24h ?? null;
          state.oilName = cached.name || "WTI Crude Oil (1 Barrel)";
          state.oilSource = "oilpriceapi (cached)";
          return true;
        }
      }
    } catch {
      // ignore
    }
  }

  try {
    const data = await fetchJson("https://api.oilpriceapi.com/v1/demo/prices");
    const prices = data?.data?.prices;
    if (Array.isArray(prices) && prices.length > 0) {
      const wti = prices.find((p) => p.code === "WTI_USD") || prices[0];
      if (wti && typeof wti.price === "number") {
        state.oilUsd = wti.price;
        state.oilChange24hPct = typeof wti.change_24h === "number" ? wti.change_24h : null;
        state.oilName = `${wti.name || "WTI Crude Oil"} (1 Barrel)`;
        state.oilSource = "oilpriceapi.com";
        try {
          localStorage.setItem(
            OIL_CACHE_KEY,
            JSON.stringify({
              price: wti.price,
              change24h: state.oilChange24hPct,
              name: state.oilName,
              savedAt: Date.now(),
            })
          );
        } catch {
          // ignore
        }
        return true;
      }
    }
  } catch (err) {
    console.warn("OilPriceAPI demo failed:", err);
  }

  try {
    const cachedRaw = localStorage.getItem(OIL_CACHE_KEY);
    if (cachedRaw) {
      const cached = JSON.parse(cachedRaw);
      if (cached.price) {
        state.oilUsd = cached.price;
        state.oilChange24hPct = cached.change24h ?? null;
        state.oilName = cached.name || "WTI Crude Oil (1 Barrel)";
        state.oilSource = "cached";
        return true;
      }
    }
  } catch {
    // ignore
  }

  return false;
}

function applyIndiaTaxes(basePer10g) {
  const dutyMult = 1 + state.settings.dutyPct / 100;
  const gstMult = 1 + state.settings.gstPct / 100;
  return basePer10g * dutyMult * gstMult + state.settings.premiumPer10g;
}

function render() {
  // Gold 1 Troy Oz
  setPriceText(els.goldUsdPrice, formatUSD(state.goldUsdPerOz, 2));
  els.goldSource.textContent = state.goldSource || "Unavailable";
  renderChangeBadge(els.goldChange, state.goldUsdPerOz, state.prevGoldUsdPerOz, formatUSD, 2);
  if (state.goldUsdPerOz != null && state.usdInr != null) {
    els.goldInrEquiv.textContent = `In INR: ${formatINR(state.goldUsdPerOz * state.usdInr, 0)}`;
  } else {
    els.goldInrEquiv.textContent = "In INR: --";
  }

  // Crude Oil
  els.oilTitle.textContent = state.oilName;
  setPriceText(els.oilUsdPrice, formatUSD(state.oilUsd, 2));
  els.oilSource.textContent = state.oilSource || "Unavailable";
  renderChangeFromPct(els.oilChange, state.oilUsd, state.oilChange24hPct, formatUSD, 2);
  if (state.oilUsd != null && state.usdInr != null) {
    els.oilInrEquiv.textContent = `In INR: ${formatINR(state.oilUsd * state.usdInr, 0)}`;
  } else {
    els.oilInrEquiv.textContent = "In INR: --";
  }

  // DXY
  setPriceText(els.dxyValue, state.dxy != null ? state.dxy.toFixed(2) : "--.--");
  els.dxySource.textContent = state.fxSource ? "ICE Formula" : "Unavailable";
  renderChangeBadge(els.dxyChange, state.dxy, state.prevDxy, (v, d) => v.toFixed(d), 2);

  // USD/INR
  setPriceText(els.usdInrPrice, state.usdInr != null ? `₹${state.usdInr.toFixed(2)}` : "₹--.--");
  els.fxSource.textContent = state.fxSource || "Unavailable";
  els.fxUpdated.textContent = `Rate Date: ${state.fxUpdated || "--"}`;
  renderChangeBadge(els.fxChange, state.usdInr, state.prevUsdInr, formatINR, 2);

  // Bhopal 24K & 22K Gold
  const unit = state.settings.unitGrams;
  els.bhopalUnitBadge.textContent = unit === 1 ? "Per 1g" : "Per 10g";
  els.bhopalSource.textContent = state.bhopalSource || "goldprice.dev";

  let base24k10g = null;
  let base22k10g = null;

  if (state.indiaSpot24kPerGram != null && state.indiaSpot22kPerGram != null) {
    base24k10g = state.indiaSpot24kPerGram * 10;
    base22k10g = state.indiaSpot22kPerGram * 10;
  } else if (state.goldUsdPerOz != null && state.usdInr != null) {
    base24k10g = (state.goldUsdPerOz / TROY_OUNCE_IN_GRAMS) * state.usdInr * 10;
    base22k10g = base24k10g * (22 / 24);
  }

  if (base24k10g != null) {
    const bhopal24k10g = applyIndiaTaxes(base24k10g);
    const bhopal22k10g = applyIndiaTaxes(base22k10g);

    // Estimate previous day Bhopal price using 24h XAU% + FX%
    let prev24k10g = null;
    let prev22k10g = null;
    if (state.prevGoldUsdPerOz != null && state.goldUsdPerOz != null) {
      const fxRatio = state.prevUsdInr && state.usdInr ? state.prevUsdInr / state.usdInr : 1;
      const goldRatio = state.prevGoldUsdPerOz / state.goldUsdPerOz;
      const prevBase24 = base24k10g * goldRatio * fxRatio;
      const prevBase22 = base22k10g * goldRatio * fxRatio;
      prev24k10g = applyIndiaTaxes(prevBase24);
      prev22k10g = applyIndiaTaxes(prevBase22);
    }

    const scale = unit === 1 ? 0.1 : 1;
    setPriceText(els.bhopal24kPrice, formatINR(bhopal24k10g * scale, 0));
    els.bhopal24kPerGram.textContent = `1g: ${formatINR(bhopal24k10g / 10, 0)} • 10g: ${formatINR(bhopal24k10g, 0)}`;
    renderChangeBadge(
      els.bhopal24kChange,
      bhopal24k10g * scale,
      prev24k10g != null ? prev24k10g * scale : null,
      formatINR,
      0
    );

    setPriceText(els.bhopal22kPrice, formatINR(bhopal22k10g * scale, 0));
    els.bhopal22kPerGram.textContent = `1g: ${formatINR(bhopal22k10g / 10, 0)} • 10g: ${formatINR(bhopal22k10g, 0)}`;
    renderChangeBadge(
      els.bhopal22kChange,
      bhopal22k10g * scale,
      prev22k10g != null ? prev22k10g * scale : null,
      formatINR,
      0
    );

    els.bhopalBreakdown.textContent =
      `Base India Spot (10g): ${formatINR(base24k10g, 0)} • Duty +${state.settings.dutyPct}% • ` +
      `GST +${state.settings.gstPct}% • Premium ${formatINR(state.settings.premiumPer10g, 0)}`;
  } else {
    els.bhopal24kPrice.textContent = "₹--";
    els.bhopal22kPrice.textContent = "₹--";
    els.bhopal24kChange.textContent = "24h: --";
    els.bhopal22kChange.textContent = "24h: --";
    els.bhopalBreakdown.textContent = "Waiting for live India gold data...";
  }
}

async function refreshAll(forceOil = false) {
  els.refreshBtn.disabled = true;
  els.statusDot.className = "dot warn";
  els.statusText.textContent = "Updating...";

  const [fxOk, goldOk, indiaOk, oilOk] = await Promise.all([
    fetchFxAndDxy(),
    fetchGoldUsd(),
    fetchIndiaGoldInr(),
    fetchCrudeOil(forceOil),
  ]);

  render();

  const allOk = fxOk && (goldOk || indiaOk) && oilOk;
  const anyOk = fxOk || goldOk || indiaOk || oilOk;

  if (allOk) {
    els.statusDot.className = "dot live";
    els.statusText.textContent = "Live";
  } else if (anyOk) {
    els.statusDot.className = "dot warn";
    els.statusText.textContent = "Partial Data";
  } else {
    els.statusDot.className = "dot err";
    els.statusText.textContent = "Offline / Blocked";
  }

  els.lastSyncTime.textContent = new Date().toLocaleTimeString();
  els.refreshBtn.disabled = false;
}

// Event Listeners
els.refreshBtn.addEventListener("click", () => refreshAll(true));

els.toggleSettingsBtn.addEventListener("click", () => {
  els.settingsPanel.classList.toggle("hidden");
});

function handleSettingsChange() {
  state.settings.dutyPct = Math.max(0, Number(els.dutyInput.value) || 0);
  state.settings.gstPct = Math.max(0, Number(els.gstInput.value) || 0);
  state.settings.premiumPer10g = Number(els.premiumInput.value) || 0;
  state.settings.unitGrams = Number(els.unitSelect.value) === 1 ? 1 : 10;
  saveSettings();
  render();
}

[els.dutyInput, els.gstInput, els.premiumInput, els.unitSelect].forEach((el) => {
  el.addEventListener("input", handleSettingsChange);
  el.addEventListener("change", handleSettingsChange);
});

els.resetSettingsBtn.addEventListener("click", () => {
  state.settings = { ...DEFAULT_SETTINGS };
  saveSettings();
  syncSettingsUI();
  render();
});

// Initialize
syncSettingsUI();
refreshAll(false);
setInterval(() => refreshAll(false), 60 * 1000);
