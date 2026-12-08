# Gold & Macro Pulse

**Live App:** [https://prtbws.github.io/goldpulse/](https://prtbws.github.io/goldpulse/)

A simple, mobile-first HTML, CSS, and JavaScript dashboard for gold investors to track live gold prices and the key macro indicators that influence gold — built using **100% free, keyless public APIs**.

## What It Shows
- **24K & 22K Gold Price (INR)** — Customizable city label, Import Duty (%), GST (%), local premium, and 1g / 10g toggle (saved in `localStorage`).
- **1 Troy Oz Gold (`XAU/USD`)** — Live global spot price + INR equivalent.
- **Brent Crude Oil (`USD/bbl`)** — Live barrel price + INR equivalent.
- **US Dollar Index (`DXY`)** — Computed live from FX rates using the official ICE geometric formula.
- **1 USD in INR (`USD/INR`)** — Live exchange rate.
- **U.S. Federal Reserve Interest Rate (`EFFR`)** — Live Effective Federal Funds Rate and FOMC target range.
- **24h Price Change** — Absolute and percentage (`%`) change from the previous day for every metric.

## Free APIs Used (No API Key Required)

| Metric | API Endpoint | Purpose |
| :--- | :--- | :--- |
| **India 24K & 22K Gold (INR)** | `https://api.goldprice.dev/v1/carat?currency=INR` | Live 24K & 22K per-gram INR spot rates |
| **1 Troy Oz Gold (`XAU/USD`)** | `https://api.gold-api.com/price/XAU` *(fallback: `https://xaus.com/api/v1/spot?compact=1`)* | Live global gold spot price |
| **Gold 24h Historical (`XAU`)** | `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@{YYYY-MM-DD}/v1/currencies/xau.json` | Previous-day gold price for 24h `%` change |
| **Brent Crude Oil** | `https://api.oilpriceapi.com/v1/demo/prices` (`BRENT_CRUDE_USD`) | Live Brent crude price & 24h `%` change (cached 15 min) |
| **USD/INR & FX Basket** | `https://open.er-api.com/v6/latest/USD` | Live `USD/INR` and currency basket for `DXY` |
| **FX 24h Historical & Fallback** | `https://api.frankfurter.dev/v1/{date}..?base=USD&symbols=INR,EUR,JPY,GBP,CAD,SEK,CHF` | Previous-day `USD/INR` and `DXY` comparison |
| **U.S. Fed Interest Rate** | `https://markets.newyorkfed.org/api/rates/unsecured/effr/last/2.json` | Official NY Fed `EFFR` rate & target range |

## Run Locally
Open `index.html` directly in any browser, or serve the folder with any static server (or deploy directly to **GitHub Pages**).

---
Author: [github.com/prtbws](https://github.com/prtbws)
