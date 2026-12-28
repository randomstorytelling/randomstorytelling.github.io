// billing.js — how a trainer actually buys Swish.
//
// There is no server, so there is no account and no card handling in this app.
// The purchase happens on a hosted checkout page; the buyer gets a license key
// by email; the key unlocks the roster offline. That is the whole mechanism,
// and it is the only honest one without a backend.
//
// TO GO LIVE, EDIT THE THREE CONSTANTS BELOW. Nothing else needs to change.
//
// 2026-09-21: there IS a server now. LICENSE_API below mints, device-binds,
// verifies and revokes keys. A key has to be redeemed online ONCE; after that
// the device carries a signed token for 30 days and refreshes it quietly
// whenever there is a line, so a gym with no signal never locks anyone out.

// Live Stripe Payment Links, created 2026-09-21 on acct_1TnjDo90Xq05dzfC.
export const CHECKOUT_URL = "";           // per-plan links live in PLANS below
export const BOOK_A_CALL   = "https://calendly.com/randomstorytelling/free-intro-call";  // 15 minutes, free, phone
export const SALES_EMAIL  = "lawrence@vybrancelabs.co";

// The license server. Empty string falls back to offline-checksum-only, which
// is what shipped before today and which anyone could forge.
export const LICENSE_API = "https://swish-license.vybrance.workers.dev";

export const PLANS = {
  free:  { name: "Solo",   price: "Free",      players: 3,        blurb: "Your own reps plus three players.", url: "" },
  pro:   { name: "Roster", price: "$29 / mo",  players: 25,       blurb: "Up to 25 players, the full week log, unlimited hand-offs.",
           url: "https://buy.stripe.com/aFa9ANglv13jeY8aYb3ZK00" },
  team:  { name: "Program",price: "$79 / mo",  players: Infinity, blurb: "A whole program: unlimited players and coaches.",
           url: "https://buy.stripe.com/5kQaER7OZaDTaHSean3ZK01" },
};

export const TRIAL_DAYS = 14;

/* ---- license keys: SW-XXXXX-CCCC, checksum-validated offline ----
   This is a trust model, not DRM: it stops casual sharing and nothing more.
   The honest upgrade path is a licence server, and the shape below is ready
   for one — validate() is the only thing that would change. */
const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function checksum(body, plan) {
  let h = plan === "team" ? 7 : plan === "player" ? 5 : 3;
  for (const ch of body) h = (h * 31 + ALPHA.indexOf(ch) + 1) % 1048576;
  let out = "";
  for (let i = 0; i < 4; i++) { out = ALPHA[h % ALPHA.length] + out; h = Math.floor(h / ALPHA.length); }
  return out;
}

// Mint a key (used by the seller, not the app: node -e to print keys for buyers)
export function mintKey(plan = "pro") {
  let body = "";
  for (let i = 0; i < 5; i++) body += ALPHA[Math.floor(Math.random() * ALPHA.length)];
  const tag = plan === "team" ? "T" : "R";
  return `SW-${tag}${body}-${checksum(tag + body, plan)}`;
}

// Shape check only. It proves a key is typed correctly, NOT that we issued it.
// Unlocking requires a token from the license server (see redeem below).
export function keyLooksValid(raw) {
  const key = (raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!key.startsWith("SW") || key.length !== 12) return null;
  const body = key.slice(2, 8);        // tag + 5
  const sum  = key.slice(8);
  const plan = { T: "team", R: "pro", P: "player" }[body[0]] || null;
  if (!plan) return null;
  return checksum(body, plan) === sum ? plan : null;
}

export function formatKey(raw) {
  const k = (raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return k.length === 12 ? `${k.slice(0, 2)}-${k.slice(2, 8)}-${k.slice(8)}` : raw;
}

export const validateKey = keyLooksValid;   // old name, same shape check

/* ------------------------- the license server ---------------------------- */
// One stable id per install, so a trainer's phone and tablet count separately
// and a key can be limited to a sensible number of devices.
export function deviceId() {
  try {
    let id = localStorage.getItem("swish.device");
    if (!id) {
      id = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now());
      localStorage.setItem("swish.device", id);
    }
    return id;
  } catch { return "no-storage"; }
}

async function call(path, payload) {
  const res = await fetch(LICENSE_API + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

// Redeem a key. Returns {ok:true, license} to store, or {ok:false, message}
// in plain English that the UI can show as-is.
export async function redeem(rawKey, deviceName = "", code = "") {
  const key = (rawKey || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!keyLooksValid(key)) {
    return { ok: false, message: "That does not look like a Swish key. It reads SW-XXXXXX-XXXX." };
  }
  if (!LICENSE_API) {                       // no server configured: old behaviour
    return { ok: true, license: { key, plan: keyLooksValid(key), token: "", exp: 0, offline: true } };
  }
  try {
    const { status, data } = await call("/redeem", { key, device: deviceId(), name: deviceName, code });
    if (status === 200 && data.ok) {
      return { ok: true, license: { key, plan: data.plan, token: data.token, exp: data.exp } };
    }
    return { ok: false, message: data.message || "That key did not go through. Write to " + SALES_EMAIL + " and we will sort it out." };
  } catch {
    return { ok: false, message: "I could not reach the license server. Get a signal for a moment and try again. You only need one." };
  }
}

// Back from checkout: trade the finished purchase for a license on this phone.
// `retry` means nothing was decided yet, and `why` says what we are waiting for.
export async function claim(session, code = "") {
  try {
    const { status, data } = await call("/claim", { session, device: deviceId(), code });
    if (status === 200 && data.ok) {
      return { ok: true, key: data.key, license: { key: data.key.replace(/[^A-Z0-9]/g, ""), plan: data.plan, token: data.token, exp: data.exp } };
    }
    if (data.error === "processing") return { ok: false, retry: true, why: "bank" };
    if (status >= 500) return { ok: false, retry: true, why: "server" };
    return { ok: false, message: data.message || "That purchase did not go through. Write to " + SALES_EMAIL + " and we will sort it out." };
  } catch { return { ok: false, retry: true, why: "signal" }; }
}

// Quiet background refresh. Extends the offline window and picks up a
// revocation. Never throws, never blocks the UI, never logs anyone out just
// because the network was down.
export async function refresh(license, code = "") {      // code: a trainer's own roster code, so their players are covered
  if (!LICENSE_API || !license?.key || license.offline) return null;
  try {
    let { status, data } = license.token ? await call("/verify", { token: license.token, code }) : { status: 401, data: {} };
    // Away for more than 30 days: the token has run out, but the key still stands.
    if (status === 401 && license.key) ({ status, data } = await call("/redeem", { key: license.key, device: deviceId(), code }));
    if (status === 200 && data.ok) return { ...license, plan: data.plan, token: data.token, exp: data.exp };
    if (status === 403) return { revoked: true, ended: data.error === "ended" };   // the one case worth acting on
    return null;
  } catch { return null; }
}

// Is this player's coach paying for them? {exp} when yes, false when no, null when nobody could say.
export async function askCover(code) {
  try {
    const { status, data } = await call("/cover", { code, device: deviceId() });
    if (status === 200 && data.ok) return { code, exp: data.exp };
    return data.error === "not_covered" || data.error === "roster_full" ? false : null;
  } catch { return null; }
}

/* ---- what this install is entitled to, right now ---- */
export function entitlement(settings) {
  // A server-issued token is the only thing that unlocks a paid plan. The old
  // offline checksum stays a typo check; on its own anyone could forge a key.
  const lic = settings.license;
  if (lic && PLANS[lic.plan] && (lic.offline || (lic.exp || 0) > Date.now())) {
    return { plan: lic.plan, ...PLANS[lic.plan], licensed: true, trialDaysLeft: 0 };
  }

  const started = Date.parse(settings.installedAt || "") || Date.now();
  const used = Math.floor((Date.now() - started) / 86400000);
  const left = Math.max(0, TRIAL_DAYS - used);
  if (left > 0) return { plan: "trial", ...PLANS.pro, name: "Trial", price: "Free for now", licensed: false, trialDaysLeft: left };
  return { plan: "free", ...PLANS.free, licensed: false, trialDaysLeft: 0 };
}

export function buyHref(plan = "pro") {
  if (PLANS[plan]?.url) return PLANS[plan].url;
  if (CHECKOUT_URL) return CHECKOUT_URL + (CHECKOUT_URL.includes("?") ? "&" : "?") + "plan=" + plan;
  const subject = encodeURIComponent(`Swish ${PLANS[plan].name} plan`);
  const body = encodeURIComponent("How many players do you train a week?");
  return `mailto:${SALES_EMAIL}?subject=${subject}&body=${body}`;
}

/* ---- the player plan ----
   10 free shots with no card, then a 7-day trial, then $9.99 a month or $69.99 a
   year. Someone who stops paying keeps their history and gets 1 scored shot a day.

   OFF until both links are filled in. While it is off, every shot is free and no
   screen mentions a price. Stripe takes the card, runs the 7 days and does the
   charging; each link must send the buyer back to /swish/?paid={CHECKOUT_SESSION_ID}.
   The free-shot count is on this phone only, like the shots themselves: clearing
   the browser starts both again. */
export const PLAYER_PLAN = {
  name: "Player", freeShots: 10, trialDays: 7, dailyAfter: 1,
  monthly: { price: "$9.99 / mo",  blurb: "Every shot scored. Cancel any time.", url: "" },
  yearly:  { price: "$69.99 / yr", blurb: "About $5.83 a month.", url: "" },
};
export const playerPlanOn = (plan = PLAYER_PLAN) => !!(plan.monthly.url && plan.yearly.url);
export const MANAGE_URL = "";             // Stripe's page to cancel or change card. Empty: they write to us

export const planName = (id) => id === "player" ? PLAYER_PLAN.name : PLANS[id]?.name || "Swish";

// Any plan bought with this app covers the person's own shots.
export function hasPlan(settings) {
  const lic = settings.license;
  return !!(lic && lic.plan && (lic.offline || (lic.exp || 0) > Date.now()));
}

const dayOf = (now) => { const d = new Date(now); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };

// May this player film another shot right now?
export function playerAccess(settings, plan = PLAYER_PLAN, now = Date.now()) {
  if (!playerPlanOn(plan)) return { allowed: true, why: "off" };
  if (hasPlan(settings)) return { allowed: true, why: "paid" };
  // Trainers film without a count. The one exception is someone who used up a player's free
  // shots: once the trainer trial is over, changing seats does not open more.
  if (settings.seat === "trainer" && ((settings.freeUsed || 0) < plan.freeShots || entitlement(settings).plan === "trial")) return { allowed: true, why: "off" };
  if (settings.cover && settings.cover.code === settings.joinedCode && settings.cover.exp > now) return { allowed: true, why: "coach" };
  const left = Math.max(0, plan.freeShots - (settings.freeUsed || 0));
  if (left > 0) return { allowed: true, why: "free", shotsLeft: left };
  if (settings.hadPlan) {
    const today = settings.dailyOn === dayOf(now) ? settings.dailyUsed || 0 : 0;
    return { allowed: today < plan.dailyAfter, why: "daily", shotsLeft: Math.max(0, plan.dailyAfter - today) };
  }
  return { allowed: false, why: "free", shotsLeft: 0 };
}

// What to write down after one scored shot. Null when the shot costs nothing.
export function countShot(settings, plan = PLAYER_PLAN, now = Date.now()) {
  const a = playerAccess(settings, plan, now);
  if (a.why === "free") return { freeUsed: (settings.freeUsed || 0) + 1 };
  if (a.why === "daily") return { dailyOn: dayOf(now), dailyUsed: (settings.dailyOn === dayOf(now) ? settings.dailyUsed || 0 : 0) + 1 };
  return null;
}
