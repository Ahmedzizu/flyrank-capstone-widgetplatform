const { env } = require("../config/env");

// IP -> geolocation with an A -> B provider fallback chain.
//
// Each provider has a mode so the fallback is *deterministic* when proving it:
//   real      - call the real free API
//   mock_ok   - always answer with a fixed location
//   mock_down - always throw (provider is "down")
//
// The mode vars are read LIVE from process.env on every call so a probe (or a
// test) can flip a provider "down" without a rebuild.
//
// Contract: enrich() NEVER throws. If every provider fails the submission is
// still enriched with { status: "unavailable" } and stored anyway.

const providerAMode = () => process.env.GEO_PROVIDER_A_MODE || "real";
const providerBMode = () => process.env.GEO_PROVIDER_B_MODE || "real";

const PRIVATE_IP = /^(10\.|127\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|::1|fc00:|fe80:|0\.0\.0\.0)/;

async function fetchJson(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { accept: "application/json", "user-agent": "flyrank-widget-capstone" }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function providerA(ip) {
  if (providerAMode() === "mock_down") throw new Error("provider A is down (mock)");
  if (providerAMode() === "mock_ok") {
    return { country: "Mockland", city: "Ayonia", source: "mock:A" };
  }
  const data = await fetchJson(
    `http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,message,country,city`,
    env.geoTimeoutMs
  );
  if (data.status !== "success") throw new Error(`ip-api: ${data.message || "lookup failed"}`);
  return { country: data.country || null, city: data.city || null, source: "ip-api.com" };
}

async function providerB(ip) {
  if (providerBMode() === "mock_down") throw new Error("provider B is down (mock)");
  if (providerBMode() === "mock_ok") {
    return { country: "Mockland", city: "Fallbackville", source: "mock:B" };
  }
  const data = await fetchJson(`https://ipapi.co/${encodeURIComponent(ip)}/json/`, env.geoTimeoutMs);
  if (data.error) throw new Error(`ipapi.co: ${data.reason || "lookup failed"}`);
  return { country: data.country_name || null, city: data.city || null, source: "ipapi.co" };
}

const CHAIN = [
  ["A", providerA],
  ["B", providerB]
];

async function enrich(ip) {
  // Loopback / LAN addresses can't be geolocated – skip the network calls
  // unless a provider is explicitly mocked "ok" (so tests still pass).
  const bothReal = providerAMode() === "real" && providerBMode() === "real";
  if ((!ip || PRIVATE_IP.test(ip)) && bothReal) {
    return { country: null, city: null, status: "unavailable", source: null };
  }

  for (const [label, provider] of CHAIN) {
    try {
      const result = await provider(ip);
      return { ...result, status: "enriched" };
    } catch (err) {
      console.warn(`[geo] provider ${label} failed: ${err.message}`);
    }
  }

  console.warn("[geo] all providers failed – storing submission without geo data");
  return { country: null, city: null, status: "unavailable", source: null };
}

module.exports = { enrich };
