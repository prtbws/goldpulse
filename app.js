// 1 troy ounce = 31.1034768 grams
const OZ_TO_GRAMS = 31.1034768;

// Keep Brent oil cached for 15 mins because OilPriceAPI free demo allows 25 requests/day
const OIL_CACHE_KEY = "brent_oil_cache";
const OIL_CACHE_TIME = 15 * 60 * 1000;

// Default gold tax & display settings (saved in localStorage)
const SETTINGS_KEY = "live_gold_settings_v1";
const DEFAULT_SETTINGS = {
  city: "Bhopal, MP",
  dutyPct: 6.0,
  gstPct: 3.0,
  premiumPer10g: 0,
  unitGrams: 10,
};

let settings = loadSettings();

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
    return saved ? { ...DEFAULT_SETTINGS, ...saved } : { ...DEFAULT_SETTINGS };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

function syncSettingsInputs() {
  $("cityInput").value = settings.city;
  $("dutyInput").value = settings.dutyPct;
  $("gstInput").value = settings.gstPct;
  $("premiumInput").value = settings.premiumPer10g;
  $("unitSelect").value = String(settings.unitGrams);
}

// Store live & previous-day prices in one simple object
const prices = {
  goldUsd: null,
  prevGoldUsd: null,
  goldSource: "--",

  india24kGram: null,
  india22kGram: null,
  bhopalSource: "--",

  brentUsd: null,
  brentChangePct: null,
  oilSource: "--",

  usdInr: null,
  prevUsdInr: null,
  fxDate: "--",
  fxSource: "--",

  dxy: null,
  prevDxy: null,

  fedRate: null,
  prevFedRate: null,
  fedTarget: "--",
  fedDate: "--",
};

// Shortcut to grab HTML elements by id
const $ = (id) => document.getElementById(id);

// Format numbers as $ or ₹
const fmtUSD = (n, dec = 2) => (n == null ? "$--" : `$${n.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec })}`);
const fmtINR = (n, dec = 0) => (n == null ? "₹--" : `₹${n.toLocaleString("en-IN", { minimumFractionDigits: dec, maximumFractionDigits: dec })}`);

// Get YYYY-MM-DD for N days ago
function dateAgo(days) {
  return new Date(Date.now() - days * 86400 * 1000).toISOString().slice(0, 10);
}

// Helper to fetch JSON safely
async function getJSON(url) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error("Request failed");
  return res.json();
}

// Calculate US Dollar Index (DXY) using the official ICE formula
function calcDXY(rates) {
  if (!rates?.EUR || !rates?.JPY || !rates?.GBP || !rates?.CAD || !rates?.SEK || !rates?.CHF) {
    return null;
  }
  return (
    50.14348112 *
    Math.pow(1 / rates.EUR, -0.576) *
    Math.pow(rates.JPY, 0.136) *
    Math.pow(1 / rates.GBP, -0.119) *
    Math.pow(rates.CAD, 0.091) *
    Math.pow(rates.SEK, 0.042) *
    Math.pow(rates.CHF, 0.036)
  );
}

// Show green/red 24h change badge
function showChange(el, now, prev, formatFn, decimals = 2) {
  if (now == null || prev == null || prev === 0) {
    el.textContent = "24h: --";
    el.className = "change neutral";
    return;
  }
  const diff = now - prev;
  const pct = (diff / prev) * 100;
  const sign = diff > 0 ? "+" : diff < 0 ? "-" : "";
  const arrow = diff > 0 ? "▲" : diff < 0 ? "▼" : "•";

  el.textContent = `${arrow} ${sign}${formatFn(Math.abs(diff), decimals)} (${sign}${Math.abs(pct).toFixed(2)}%)`;
  el.className = `change ${diff > 0 ? "up" : diff < 0 ? "down" : "neutral"}`;
}

// 1. Fetch USD -> INR and DXY (plus yesterday's rates from Frankfurter)
async function loadFxAndDxy() {
  try {
    const data = await getJSON("https://open.er-api.com/v6/latest/USD");
    prices.usdInr = Number(data.rates.INR);
    prices.dxy = calcDXY(data.rates);
    prices.fxSource = "open.er-api.com";
    prices.fxDate = new Date(data.time_last_update_utc).toLocaleDateString();
  } catch (e) {
    console.warn("FX primary failed:", e);
  }

  // Get previous day FX rates for 24h change (and fallback if primary failed)
  try {
    const hist = await getJSON(`https://api.frankfurter.dev/v1/${dateAgo(7)}..?base=USD&symbols=INR,EUR,JPY,GBP,CAD,SEK,CHF`);
    const days = Object.keys(hist.rates).sort();
    const todayRates = hist.rates[days[days.length - 1]];
    const prevRates = hist.rates[days[days.length - 2] || days[days.length - 1]];

    if (!prices.usdInr && todayRates) {
      prices.usdInr = Number(todayRates.INR);
      prices.dxy = calcDXY(todayRates);
      prices.fxSource = "frankfurter.dev";
      prices.fxDate = days[days.length - 1];
    }
    if (prevRates) {
      prices.prevUsdInr = Number(prevRates.INR);
      prices.prevDxy = calcDXY(prevRates);
    }
  } catch (e) {
    console.warn("Frankfurter history failed:", e);
  }
}

// 2. Fetch 1 Troy Oz Gold (XAU/USD) + yesterday's price
async function loadGoldUsd() {
  try {
    const data = await getJSON("https://api.gold-api.com/price/XAU");
    prices.goldUsd = data.price;
    prices.goldSource = "gold-api.com";
  } catch {
    try {
      const data = await getJSON("https://xaus.com/api/v1/spot?compact=1");
      prices.goldUsd = data.spot_usd_oz;
      prices.goldSource = "xaus.com";
    } catch (e) {
      console.warn("Gold USD failed:", e);
    }
  }

  // Yesterday's XAU/USD from free CDN
  for (const d of [1, 2]) {
    try {
      const prev = await getJSON(`https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${dateAgo(d)}/v1/currencies/xau.json`);
      if (prev?.xau?.usd) {
        prices.prevGoldUsd = prev.xau.usd;
        break;
      }
    } catch {
      // try 2 days ago if 1 day ago isn't published yet
    }
  }
}

// 3. Fetch India 24K & 22K gold per gram in INR
async function loadIndiaGold() {
  try {
    const data = await getJSON("https://api.goldprice.dev/v1/carat?currency=INR");
    prices.india24kGram = Number(data.price_gram_24k);
    prices.india22kGram = Number(data.price_gram_22k);
    prices.bhopalSource = "goldprice.dev";
  } catch {
    prices.bhopalSource = "XAU + FX fallback";
  }
}

// 4. Fetch Brent Crude Oil (with 15-min cache)
async function loadBrentOil(force = false) {
  const cached = JSON.parse(localStorage.getItem(OIL_CACHE_KEY) || "null");
  if (!force && cached && Date.now() - cached.time < OIL_CACHE_TIME) {
    prices.brentUsd = cached.price;
    prices.brentChangePct = cached.change24h;
    prices.oilSource = "oilpriceapi (cached)";
    return;
  }

  try {
    const data = await getJSON("https://api.oilpriceapi.com/v1/demo/prices");
    const brent = data.data.prices.find((item) => item.code === "BRENT_CRUDE_USD");
    if (brent) {
      prices.brentUsd = brent.price;
      prices.brentChangePct = brent.change_24h;
      prices.oilSource = "oilpriceapi.com";
      localStorage.setItem(OIL_CACHE_KEY, JSON.stringify({ price: brent.price, change24h: brent.change_24h, time: Date.now() }));
      return;
    }
  } catch (e) {
    console.warn("Brent oil fetch failed:", e);
  }

  // Use old cache if API rate limit is hit
  if (cached) {
    prices.brentUsd = cached.price;
    prices.brentChangePct = cached.change24h;
    prices.oilSource = "cached";
  }
}

// 5. Fetch U.S. Federal Reserve Effective Funds Rate (EFFR)
async function loadFedRate() {
  try {
    const data = await getJSON("https://markets.newyorkfed.org/api/rates/unsecured/effr/last/2.json");
    const list = data?.refRates;
    if (Array.isArray(list) && list.length > 0) {
      const latest = list[0];
      const prev = list[1];
      prices.fedRate = Number(latest.percentRate);
      prices.prevFedRate = prev ? Number(prev.percentRate) : null;
      prices.fedTarget = `${latest.targetRateFrom.toFixed(2)}% – ${latest.targetRateTo.toFixed(2)}%`;
      prices.fedDate = latest.effectiveDate;
    }
  } catch (e) {
    console.warn("Fed rate fetch failed:", e);
  }
}

// Update all numbers on the webpage
function updateUI() {
  // 1 oz Gold
  $("goldUsdPrice").textContent = fmtUSD(prices.goldUsd);
  $("goldSource").textContent = prices.goldSource;
  showChange($("goldChange"), prices.goldUsd, prices.prevGoldUsd, fmtUSD, 2);
  $("goldInrEquiv").textContent = prices.goldUsd && prices.usdInr ? `In INR: ${fmtINR(prices.goldUsd * prices.usdInr)}` : "In INR: --";

  // Brent Crude Oil
  $("oilTitle").textContent = "Brent Crude Oil (1 Barrel)";
  $("oilUsdPrice").textContent = fmtUSD(prices.brentUsd);
  $("oilSource").textContent = prices.oilSource;
  const prevBrent = prices.brentUsd && prices.brentChangePct != null ? prices.brentUsd / (1 + prices.brentChangePct / 100) : null;
  showChange($("oilChange"), prices.brentUsd, prevBrent, fmtUSD, 2);
  $("oilInrEquiv").textContent = prices.brentUsd && prices.usdInr ? `In INR: ${fmtINR(prices.brentUsd * prices.usdInr)}` : "In INR: --";

  // DXY
  $("dxyValue").textContent = prices.dxy ? prices.dxy.toFixed(2) : "--.--";
  $("dxySource").textContent = prices.dxy ? "ICE Formula" : "--";
  showChange($("dxyChange"), prices.dxy, prices.prevDxy, (v, d) => v.toFixed(d), 2);

  // USD/INR
  $("usdInrPrice").textContent = prices.usdInr ? `₹${prices.usdInr.toFixed(2)}` : "₹--.--";
  $("fxSource").textContent = prices.fxSource;
  $("fxUpdated").textContent = `Rate Date: ${prices.fxDate}`;
  showChange($("fxChange"), prices.usdInr, prices.prevUsdInr, fmtINR, 2);

  // U.S. Federal Reserve Rate
  $("fedRate").textContent = prices.fedRate != null ? `${prices.fedRate.toFixed(2)}%` : "--.--%";
  $("fedTarget").textContent = `Target: ${prices.fedTarget} (${prices.fedDate})`;
  $("fedSource").textContent = prices.fedRate != null ? "NY Fed" : "--";
  showChange($("fedChange"), prices.fedRate, prices.prevFedRate, (v, d) => `${v.toFixed(d)}%`, 2);

  // City Gold (24K & 22K)
  $("cityLabel").textContent = settings.city || "Bhopal, MP";
  $("bhopalSource").textContent = prices.bhopalSource;
  $("bhopalUnitBadge").textContent = settings.unitGrams === 1 ? "Per 1g" : "Per 10g";

  let base24_10g = prices.india24kGram ? prices.india24kGram * 10 : null;
  let base22_10g = prices.india22kGram ? prices.india22kGram * 10 : null;

  // Fallback calculation if goldprice.dev is unavailable
  if (!base24_10g && prices.goldUsd && prices.usdInr) {
    base24_10g = (prices.goldUsd / OZ_TO_GRAMS) * prices.usdInr * 10;
    base22_10g = base24_10g * (22 / 24);
  }

  if (base24_10g) {
    const taxMultiplier = (1 + settings.dutyPct / 100) * (1 + settings.gstPct / 100);
    const bhopal24_10g = base24_10g * taxMultiplier + settings.premiumPer10g;
    const bhopal22_10g = base22_10g * taxMultiplier + settings.premiumPer10g;
    const scale = settings.unitGrams === 1 ? 0.1 : 1;

    $("bhopal24kPrice").textContent = fmtINR(bhopal24_10g * scale);
    $("bhopal24kPerGram").textContent = `1g: ${fmtINR(bhopal24_10g / 10)} • 10g: ${fmtINR(bhopal24_10g)}`;

    $("bhopal22kPrice").textContent = fmtINR(bhopal22_10g * scale);
    $("bhopal22kPerGram").textContent = `1g: ${fmtINR(bhopal22_10g / 10)} • 10g: ${fmtINR(bhopal22_10g)}`;

    // Estimate yesterday's Bhopal price using yesterday's XAU & FX ratio
    const goldRatio = prices.prevGoldUsd && prices.goldUsd ? prices.prevGoldUsd / prices.goldUsd : null;
    const fxRatio = prices.prevUsdInr && prices.usdInr ? prices.prevUsdInr / prices.usdInr : 1;
    const prev24 = goldRatio ? (base24_10g * goldRatio * fxRatio * taxMultiplier + settings.premiumPer10g) * scale : null;
    const prev22 = goldRatio ? (base22_10g * goldRatio * fxRatio * taxMultiplier + settings.premiumPer10g) * scale : null;

    showChange($("bhopal24kChange"), bhopal24_10g * scale, prev24, fmtINR, 0);
    showChange($("bhopal22kChange"), bhopal22_10g * scale, prev22, fmtINR, 0);

    $("bhopalBreakdown").textContent =
      `Base India Spot (10g): ${fmtINR(base24_10g)} • Duty +${settings.dutyPct}% • GST +${settings.gstPct}% • Premium ${fmtINR(settings.premiumPer10g)}`;
  }
}

// Refresh all APIs together
async function refreshAll(forceOil = false) {
  $("refreshBtn").disabled = true;
  $("statusDot").className = "dot warn";
  $("statusText").textContent = "Updating...";

  await Promise.all([loadFxAndDxy(), loadGoldUsd(), loadIndiaGold(), loadBrentOil(forceOil), loadFedRate()]);
  updateUI();

  const ok = prices.usdInr && (prices.goldUsd || prices.india24kGram) && prices.brentUsd;
  $("statusDot").className = ok ? "dot live" : "dot warn";
  $("statusText").textContent = ok ? "Live" : "Partial Data";
  $("lastSyncTime").textContent = new Date().toLocaleTimeString();
  $("refreshBtn").disabled = false;
}

// Settings controls
$("toggleSettingsBtn").addEventListener("click", () => $("settingsPanel").classList.toggle("hidden"));
$("closeSettingsBtn").addEventListener("click", () => $("settingsPanel").classList.add("hidden"));
$("refreshBtn").addEventListener("click", () => refreshAll(true));

["cityInput", "dutyInput", "gstInput", "premiumInput", "unitSelect"].forEach((id) => {
  $(id).addEventListener("input", () => {
    settings.city = $("cityInput").value.trim() || "Bhopal, MP";
    settings.dutyPct = Number($("dutyInput").value) || 0;
    settings.gstPct = Number($("gstInput").value) || 0;
    settings.premiumPer10g = Number($("premiumInput").value) || 0;
    settings.unitGrams = Number($("unitSelect").value) === 1 ? 1 : 10;
    saveSettings();
    updateUI();
  });
});

$("resetSettingsBtn").addEventListener("click", () => {
  settings = { ...DEFAULT_SETTINGS };
  saveSettings();
  syncSettingsInputs();
  updateUI();
});

// Start app and auto-refresh every 60 seconds
syncSettingsInputs();
refreshAll(false);
setInterval(() => refreshAll(false), 60 * 1000);

// PWA: register service worker & handle direct browser "Install" button
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}

let deferredPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredPrompt = e;
  $("installAppBtn").classList.remove("hidden");
});

$("installAppBtn").addEventListener("click", async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  $("installAppBtn").classList.add("hidden");
});

// Share button for live link
$("shareBtn").addEventListener("click", async () => {
  const shareUrl = "https://prtbws.github.io/goldpulse";
  if (navigator.share) {
    try {
      await navigator.share({
        title: "Gold & Macro Pulse",
        text: "Track live 24K/22K gold prices and macro drivers:",
        url: shareUrl,
      });
      return;
    } catch {
      // user cancelled or share failed; fall through to clipboard
    }
  }
  try {
    await navigator.clipboard.writeText(shareUrl);
    $("shareBtnText").textContent = "Copied!";
    setTimeout(() => {
      $("shareBtnText").textContent = "Share";
    }, 1800);
  } catch {
    window.prompt("Copy link:", shareUrl);
  }
});
