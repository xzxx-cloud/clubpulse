/**
 * ClubPulse 24/7 Web Push Backend — Cloudflare Worker (Zero Dependencies)
 * -----------------------------------------------------------------------
 * - 100% Free Tier Friendly:
 *     * Cron Trigger (* * * * *) = 1,440 req/day (Free quota: 100,000/day)
 *     * Smart KV writes: only writes when scores/news/subscribers change (<100/day vs 1,000 free)
 * - Auto-generates & stores VAPID P-256 keys inside CLUBPULSE_KV on first run (no CLI needed!)
 * - Full RFC 8291 (aes128gcm) payload encryption & RFC 8292 (VAPID ES256) using native Web Crypto API
 *
 * Required Cloudflare Bindings:
 *   1. KV Namespace binding named: CLUBPULSE_KV
 *   2. Cron Trigger: * * * * *   (every 1 minute)
 */

const TRANSFER_RE = /transfer|sign|bid|loan|contract|target|deal|window|move|join/i;
const INJURY_RE = /injur|fit|fitness|return|sidelined|blow|knock|scan|team news|doubt|suspend/i;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

function jsonRes(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS }
  });
}

function normKey(name) {
  return String(name || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
}

function httpsUrl(u) {
  return u ? String(u).replace(/^http:\/\//i, "https://") : "";
}

function formatYYYYMMDD(d) {
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
}

/* =========================================================
   BASE64URL & BINARY HELPERS
   ========================================================= */
function b64urlEncode(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = "";
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(str) {
  const s = String(str || "").replace(/-/g, "+").replace(/_/g, "/");
  const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
  const bin = atob(s + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function concatBytes(...arrays) {
  const total = arrays.reduce((sum, a) => sum + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

const textEnc = new TextEncoder();

async function hmacSha256(keyBytes, dataBytes) {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, dataBytes);
  return new Uint8Array(sig);
}

/* =========================================================
   AUTO-MANAGED VAPID KEYPAIR (Stored privately in KV)
   ========================================================= */
async function getOrCreateVapidKeys(env) {
  const stored = await env.CLUBPULSE_KV.get("vapid_keys_v1", "json");
  if (stored && stored.publicKeyB64 && stored.privateJwk) {
    return stored;
  }
  const kp = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"]
  );
  const rawPub = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  const privateJwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
  const record = {
    publicKeyB64: b64urlEncode(rawPub),
    privateJwk,
    createdAt: Date.now()
  };
  await env.CLUBPULSE_KV.put("vapid_keys_v1", JSON.stringify(record));
  return record;
}

/* =========================================================
   RFC 8292: VAPID ES256 JWT AUTHENTICATION
   ========================================================= */
async function buildVapidAuthHeader(endpoint, vapidKeys, subject) {
  const origin = new URL(endpoint).origin;
  const headerB64 = b64urlEncode(textEnc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const payloadB64 = b64urlEncode(textEnc.encode(JSON.stringify({
    aud: origin,
    exp,
    sub: subject || "mailto:alerts@clubpulse.app"
  })));
  const unsigned = `${headerB64}.${payloadB64}`;

  const privateKey = await crypto.subtle.importKey(
    "jwk",
    vapidKeys.privateJwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"]
  );

  // Web Crypto ECDSA produces raw IEEE P1363 (r || s, 64 bytes), which is exact JWT ES256 format
  const sigBuf = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    privateKey,
    textEnc.encode(unsigned)
  );
  const jwt = `${unsigned}.${b64urlEncode(new Uint8Array(sigBuf))}`;
  return `vapid t=${jwt}, k=${vapidKeys.publicKeyB64}`;
}

/* =========================================================
   RFC 8291 + RFC 8188: AES-128-GCM WEB PUSH ENCRYPTION
   ========================================================= */
async function encryptWebPushPayload(subscription, payloadObj) {
  const uaPublicBytes = b64urlDecode(subscription.keys.p256dh);
  const authSecretBytes = b64urlDecode(subscription.keys.auth);

  // 1. Ephemeral P-256 ECDH keypair for this message
  const asKeyPair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"]
  );
  const asPublicBytes = new Uint8Array(await crypto.subtle.exportKey("raw", asKeyPair.publicKey));

  // 2. Import subscriber's P-256 public key & derive shared ECDH secret
  const uaPublicKey = await crypto.subtle.importKey(
    "raw",
    uaPublicBytes,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    []
  );
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: uaPublicKey },
      asKeyPair.privateKey,
      256
    )
  );

  // 3. Derive IKM using subscriber auth_secret (RFC 8291 Section 3.3)
  const prkKey = await hmacSha256(authSecretBytes, ecdhSecret);
  const keyInfo = concatBytes(
    textEnc.encode("WebPush: info\0"),
    uaPublicBytes,
    asPublicBytes,
    new Uint8Array([1])
  );
  const ikm = await hmacSha256(prkKey, keyInfo);

  // 4. Derive 16-byte CEK and 12-byte Nonce with random 16-byte salt
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmacSha256(salt, ikm);
  const cekFull = await hmacSha256(prk, concatBytes(textEnc.encode("Content-Encoding: aes128gcm\0"), new Uint8Array([1])));
  const cekBytes = cekFull.slice(0, 16);
  const nonceFull = await hmacSha256(prk, concatBytes(textEnc.encode("Content-Encoding: nonce\0"), new Uint8Array([1])));
  const nonceBytes = nonceFull.slice(0, 12);

  // 5. Pad plaintext with final-record delimiter 0x02 & encrypt with AES-128-GCM
  const plainBytes = textEnc.encode(JSON.stringify(payloadObj));
  const paddedPlain = concatBytes(plainBytes, new Uint8Array([2]));

  const aesKey = await crypto.subtle.importKey(
    "raw",
    cekBytes,
    { name: "AES-GCM" },
    false,
    ["encrypt"]
  );
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonceBytes },
      aesKey,
      paddedPlain
    )
  );

  // 6. Build RFC 8188 aes128gcm header: salt(16) || rs(4, BE=4096) || idlen(1=65) || as_public(65) || ciphertext
  const rsBytes = new Uint8Array([0, 0, 16, 0]); // 4096 big-endian
  const idLenBytes = new Uint8Array([asPublicBytes.length]); // 65
  return concatBytes(salt, rsBytes, idLenBytes, asPublicBytes, ciphertext);
}

async function sendWebPush(subscription, payloadObj, vapidKeys, subject) {
  try {
    const body = await encryptWebPushPayload(subscription, payloadObj);
    const authHeader = await buildVapidAuthHeader(subscription.endpoint, vapidKeys, subject);

    const res = await fetch(subscription.endpoint, {
      method: "POST",
      headers: {
        "Authorization": authHeader,
        "Content-Type": "application/octet-stream",
        "Content-Encoding": "aes128gcm",
        "TTL": "3600",
        "Urgency": "high"
      },
      body
    });

    const expired = res.status === 404 || res.status === 410;
    return { ok: res.ok, status: res.status, expired };
  } catch (err) {
    return { ok: false, status: 0, expired: false, error: String(err) };
  }
}

/* =========================================================
   ESPN LIVE SCORE & NEWS POLLER (Runs on 1-min Cron Trigger)
   ========================================================= */
async function fetchJsonSafe(url, ms = 7500) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { "User-Agent": "ClubPulse-Worker/1.0" } });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

function getClubAlertConfig(alertsMap, clubName) {
  const defaults = { enabled: true, kickoff: true, goals: true, fulltime: true, news: true, transfers: true, injuries: true };
  return { ...defaults, ...((alertsMap && alertsMap[normKey(clubName)]) || {}) };
}

async function pollLiveScoresAndNews(env) {
  if (!env.CLUBPULSE_KV) return { ok: false, error: "CLUBPULSE_KV binding missing" };

  const subsObj = (await env.CLUBPULSE_KV.get("subs_v1", "json")) || {};
  const subEntries = Object.entries(subsObj);
  if (subEntries.length === 0) {
    return { ok: true, subscribers: 0, sent: 0 };
  }

  const state = (await env.CLUBPULSE_KV.get("state_v1", "json")) || { matches: {}, seenNews: [], lastCron: 0 };
  const matchesSnap = state.matches || {};
  const seenNewsSet = new Set(Array.isArray(state.seenNews) ? state.seenNews : []);
  const vapidKeys = await getOrCreateVapidKeys(env);
  const subject = env.VAPID_SUBJECT || "mailto:alerts@clubpulse.app";

  // Collect all unique leagues & clubs across subscribers
  const leaguesSet = new Set(["uefa.champions", "uefa.europa"]);
  const uniqueNewsClubs = new Map();
  for (const [, subRec] of subEntries) {
    for (const c of (subRec.followedClubs || [])) {
      if (c && c.league) leaguesSet.add(c.league);
      if (c && c.league && c.espnId && !uniqueNewsClubs.has(`${c.league}_${c.espnId}`)) {
        uniqueNewsClubs.set(`${c.league}_${c.espnId}`, c);
      }
    }
  }

  // Dates to check: today UTC (and yesterday UTC if before 04:00 UTC so late night games don't drop off)
  const now = new Date();
  const dates = [formatYYYYMMDD(now)];
  if (now.getUTCHours() < 4) {
    const yest = new Date(now.getTime() - 86400000);
    dates.push(formatYYYYMMDD(yest));
  }

  let stateDirty = false;
  let subsDirty = false;
  let totalSent = 0;
  const expiredEndpoints = new Set();

  // 1. Poll live scoreboards for followed leagues
  const leagueList = Array.from(leaguesSet).slice(0, 10);
  const scoreboards = await Promise.all(
    leagueList.flatMap((lg) =>
      dates.map(async (ymd) => {
        const data = await fetchJsonSafe(`https://site.api.espn.com/apis/site/v2/sports/soccer/${lg}/scoreboard?dates=${ymd}`, 7000);
        return { lg, data };
      })
    )
  );

  const seenEventIdsThisTick = new Set();

  for (const { lg, data } of scoreboards) {
    if (!data || !Array.isArray(data.events)) continue;
    const lgName = (data.leagues && data.leagues[0] && data.leagues[0].name) || lg;

    for (const ev of data.events) {
      if (!ev || !ev.id || seenEventIdsThisTick.has(ev.id)) continue;
      seenEventIdsThisTick.add(ev.id);

      const comp = ev.competitions && ev.competitions[0];
      const comps = (comp && comp.competitors) || [];
      if (comps.length < 2) continue;

      const home = comps.find((c) => c.homeAway === "home") || comps[0];
      const away = comps.find((c) => c.homeAway === "away") || comps[1];
      const st = (comp && comp.status && comp.status.type) || {};
      const curState = st.state || "pre";
      const hScore = String(home.score ?? "0");
      const aScore = String(away.score ?? "0");
      const scoreStr = `${hScore}-${aScore}`;
      const hName = (home.team && (home.team.shortDisplayName || home.team.displayName)) || "Home";
      const aName = (away.team && (away.team.shortDisplayName || away.team.displayName)) || "Away";

      const prev = matchesSnap[ev.id];
      const changed = !prev || prev.state !== curState || prev.scoreStr !== scoreStr;
      if (!changed) continue;

      matchesSnap[ev.id] = { state: curState, scoreStr, ts: Date.now() };
      stateDirty = true;

      // Baseline seed on first sight -> do NOT send notifications for already-started/finished matches
      if (!prev) continue;

      // Notify every subscriber following either club in this match
      for (const [epKey, subRec] of subEntries) {
        if (expiredEndpoints.has(epKey) || !subRec.subscription) continue;

        const matchedClubs = (subRec.followedClubs || []).filter((fc) => {
          const fn = normKey(fc.name), fs = normKey(fc.short || fc.name);
          return comps.some((c) => {
            const tid = String(c.id || (c.team && c.team.id) || "");
            if (fc.espnId && tid && String(fc.espnId) === tid) return true;
            const t1 = normKey((c.team && c.team.displayName) || "");
            const t2 = normKey((c.team && c.team.shortDisplayName) || "");
            return (t1 && (t1 === fn || t1.includes(fs))) || (t2 && (t2 === fs || t2 === fn));
          });
        });

        if (matchedClubs.length === 0) continue;

        // Build deduplicated alert(s) for this subscriber
        let wantsKickoff = false, wantsGoal = false, wantsFT = false;
        let primaryClub = matchedClubs[0];
        for (const fc of matchedClubs) {
          const cfg = getClubAlertConfig(subRec.clubAlertsMap, fc.name);
          if (!cfg.enabled) continue;
          if (cfg.kickoff) { wantsKickoff = true; primaryClub = fc; }
          if (cfg.goals) { wantsGoal = true; primaryClub = fc; }
          if (cfg.fulltime) { wantsFT = true; primaryClub = fc; }
        }

        const alertsToSend = [];
        if (prev.state === "pre" && curState === "in" && wantsKickoff) {
          alertsToSend.push({
            title: `Kickoff · ${primaryClub.short || primaryClub.name}`,
            body: `${hName} vs ${aName} is underway! (${lgName})`,
            icon: httpsUrl(primaryClub.logo),
            tag: `ko_${ev.id}`,
            url: "./"
          });
        }
        if ((curState === "in" || curState === "post") && prev.scoreStr !== scoreStr && wantsGoal) {
          alertsToSend.push({
            title: `GOAL! ${hName} ${hScore} - ${aScore} ${aName}`,
            body: `${st.shortDetail || "LIVE"} · ${lgName}`,
            icon: httpsUrl(primaryClub.logo),
            tag: `goal_${ev.id}_${scoreStr}`,
            url: "./"
          });
        }
        if (prev.state === "in" && curState === "post" && wantsFT) {
          alertsToSend.push({
            title: `Full Time · ${hName} ${hScore} - ${aScore} ${aName}`,
            body: lgName,
            icon: httpsUrl(primaryClub.logo),
            tag: `ft_${ev.id}`,
            url: "./"
          });
        }

        for (const payload of alertsToSend) {
          const res = await sendWebPush(subRec.subscription, payload, vapidKeys, subject);
          if (res.ok) totalSent++;
          else if (res.expired) expiredEndpoints.add(epKey);
        }
      }
    }
  }

  // 2. Every 5 minutes, check breaking club news / transfers / injuries for up to 6 unique clubs
  if (now.getUTCMinutes() % 5 === 0) {
    const clubsForNews = Array.from(uniqueNewsClubs.values()).slice(0, 6);
    const newsSeeded = seenNewsSet.size > 0;
    const newsBatches = await Promise.all(
      clubsForNews.map(async (club) => {
        const data = await fetchJsonSafe(
          `https://site.api.espn.com/apis/site/v2/sports/soccer/${club.league}/news?team=${club.espnId}&limit=4`,
          6500
        );
        return { club, articles: (data && data.articles) || [] };
      })
    );

    for (const { club, articles } of newsBatches) {
      let sentForClub = 0;
      for (const a of articles) {
        const sid = "espn_" + (a.id || (a.links && a.links.web && a.links.web.href));
        if (!sid || seenNewsSet.has(sid)) continue;
        seenNewsSet.add(sid);
        stateDirty = true;

        // Seed on first-ever run without spamming old headlines
        if (!newsSeeded || sentForClub >= 1) continue;

        const txt = `${a.headline || ""} ${a.description || ""}`;
        const isTransfer = TRANSFER_RE.test(txt);
        const isInjury = INJURY_RE.test(txt);

        for (const [epKey, subRec] of subEntries) {
          if (expiredEndpoints.has(epKey) || !subRec.subscription) continue;
          const followsClub = (subRec.followedClubs || []).some((fc) => normKey(fc.name) === normKey(club.name));
          if (!followsClub) continue;

          const cfg = getClubAlertConfig(subRec.clubAlertsMap, club.name);
          if (!cfg.enabled) continue;

          let tagLabel = "";
          if (isTransfer && cfg.transfers) tagLabel = "Transfer Alert";
          else if (isInjury && cfg.injuries) tagLabel = "Injury Update";
          else if (cfg.news) tagLabel = "Club News";
          if (!tagLabel) continue;

          const res = await sendWebPush(
            subRec.subscription,
            {
              title: `${club.short || club.name} · ${tagLabel}`,
              body: a.headline || "New club update",
              icon: httpsUrl(club.logo),
              tag: `news_${sid}`,
              url: "./"
            },
            vapidKeys,
            subject
          );
          if (res.ok) { totalSent++; sentForClub++; }
          else if (res.expired) expiredEndpoints.add(epKey);
        }
      }
    }
  }

  // Prune expired subscriptions
  if (expiredEndpoints.size > 0) {
    for (const epKey of expiredEndpoints) delete subsObj[epKey];
    subsDirty = true;
  }

  // Prune old match snapshots (>48h) only when we are already writing state
  if (stateDirty) {
    const cutoff = Date.now() - 48 * 3600 * 1000;
    for (const [eid, snap] of Object.entries(matchesSnap)) {
      if (snap && snap.ts && snap.ts < cutoff) delete matchesSnap[eid];
    }
    await env.CLUBPULSE_KV.put("state_v1", JSON.stringify({
      matches: matchesSnap,
      seenNews: Array.from(seenNewsSet).slice(-240),
      lastCron: Date.now()
    }));
  }

  if (subsDirty) {
    await env.CLUBPULSE_KV.put("subs_v1", JSON.stringify(subsObj));
  }

  return { ok: true, subscribers: Object.keys(subsObj).length, sent: totalSent, stateUpdated: stateDirty };
}

/* =========================================================
   HTTP ROUTES + CRON EXPORT
   ========================================================= */
export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (!env.CLUBPULSE_KV) {
      if (path === "/") {
        return new Response(
          `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:system-ui;background:#080b12;color:#f8fafc;padding:24px;line-height:1.5"><h2>⚠️ Almost Ready: Bind KV Namespace</h2><p>In Cloudflare Dashboard → your Worker → <b>Settings → Bindings → Add → KV namespace</b>:</p><ul><li>Variable name: <code>CLUBPULSE_KV</code></li><li>Choose your KV namespace → Save &amp; Deploy</li></ul></body>`,
          { status: 500, headers: { "Content-Type": "text/html; charset=utf-8" } }
        );
      }
      return jsonRes({ ok: false, error: "CLUBPULSE_KV binding not configured in Cloudflare Dashboard" }, 500);
    }

    // 1. Friendly Browser Status Page
    if (path === "/" && request.method === "GET") {
      const vapid = await getOrCreateVapidKeys(env);
      const subsObj = (await env.CLUBPULSE_KV.get("subs_v1", "json")) || {};
      const state = (await env.CLUBPULSE_KV.get("state_v1", "json")) || {};
      const subCount = Object.keys(subsObj).length;
      const lastCronStr = state.lastCron ? new Date(state.lastCron).toUTCString() : "Waiting for first match/news change";
      return new Response(
        `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:system-ui;background:#080b12;color:#f8fafc;padding:24px;max-width:560px;margin:0 auto;line-height:1.55">
          <h2 style="color:#4ade80;margin-bottom:6px">⚡ ClubPulse 24/7 Push Server Online</h2>
          <p style="color:#94a3b8;margin-top:0">Copy this page's URL and paste it into <b>ClubPulse → Settings → System → 24/7 Cloud Push</b>.</p>
          <div style="background:#121826;border:1px solid #26324d;border-radius:14px;padding:14px;font-size:14px">
            <div><b>KV Storage:</b> Connected ✅</div>
            <div><b>VAPID Keys:</b> Active (${vapid.publicKeyB64.slice(0, 14)}...) ✅</div>
            <div><b>Subscribed Phones:</b> ${subCount}</div>
            <div><b>Last State Sync:</b> ${lastCronStr}</div>
          </div>
        </body>`,
        { headers: { "Content-Type": "text/html; charset=utf-8" } }
      );
    }

    // 2. Return VAPID Public Key for browser PushManager.subscribe()
    if (path === "/vapid-public-key" && request.method === "GET") {
      const vapid = await getOrCreateVapidKeys(env);
      return jsonRes({ ok: true, publicKey: vapid.publicKeyB64 });
    }

    // 3. Save or update a phone's push subscription + followed clubs & alert rules
    if (path === "/subscribe" && request.method === "POST") {
      try {
        const body = await request.json();
        const sub = body && body.subscription;
        if (!sub || !sub.endpoint || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) {
          return jsonRes({ ok: false, error: "Invalid push subscription payload" }, 400);
        }
        const subsObj = (await env.CLUBPULSE_KV.get("subs_v1", "json")) || {};
        subsObj[sub.endpoint] = {
          subscription: sub,
          followedClubs: Array.isArray(body.followedClubs) ? body.followedClubs.slice(0, 12) : [],
          clubAlertsMap: body.clubAlertsMap || {},
          updatedAt: Date.now()
        };
        await env.CLUBPULSE_KV.put("subs_v1", JSON.stringify(subsObj));
        return jsonRes({ ok: true, subscribers: Object.keys(subsObj).length });
      } catch (e) {
        return jsonRes({ ok: false, error: String(e) }, 400);
      }
    }

    // 4. Unsubscribe a phone
    if (path === "/unsubscribe" && request.method === "POST") {
      try {
        const body = await request.json();
        const ep = body && body.endpoint;
        if (!ep) return jsonRes({ ok: false, error: "Missing endpoint" }, 400);
        const subsObj = (await env.CLUBPULSE_KV.get("subs_v1", "json")) || {};
        if (subsObj[ep]) {
          delete subsObj[ep];
          await env.CLUBPULSE_KV.put("subs_v1", JSON.stringify(subsObj));
        }
        return jsonRes({ ok: true });
      } catch (e) {
        return jsonRes({ ok: false, error: String(e) }, 400);
      }
    }

    // 5. Send a REAL Web Push test (supports ?delay=5 so user can swipe the app closed first!)
    if (path === "/test" && request.method === "POST") {
      try {
        const body = await request.json();
        const ep = body && body.endpoint;
        const delaySec = Math.max(0, Math.min(15, Number(body && body.delaySec) || 0));
        const subsObj = (await env.CLUBPULSE_KV.get("subs_v1", "json")) || {};
        const subRec = ep ? subsObj[ep] : Object.values(subsObj)[0];
        if (!subRec || !subRec.subscription) {
          return jsonRes({ ok: false, error: "Phone is not subscribed yet" }, 404);
        }
        const vapid = await getOrCreateVapidKeys(env);
        const subject = env.VAPID_SUBJECT || "mailto:alerts@clubpulse.app";
        const club = (subRec.followedClubs && subRec.followedClubs[0]) || { short: "ClubPulse", logo: "" };
        const payload = {
          title: body.title || `⚽ GOAL! ${club.short || club.name || "ClubPulse"} 2 - 1 Rivals`,
          body: body.body || "24/7 Cloud Web Push verified — works even when ClubPulse is completely closed!",
          icon: httpsUrl(club.logo) || "./icon-192.png",
          tag: "cp_cloud_test",
          url: "./"
        };

        if (delaySec > 0) {
          ctx.waitUntil((async () => {
            await new Promise((r) => setTimeout(r, delaySec * 1000));
            await sendWebPush(subRec.subscription, payload, vapid, subject);
          })());
          return jsonRes({ ok: true, scheduledInSec: delaySec });
        }

        const res = await sendWebPush(subRec.subscription, payload, vapid, subject);
        return jsonRes({ ok: res.ok, pushStatus: res.status, expired: res.expired });
      } catch (e) {
        return jsonRes({ ok: false, error: String(e) }, 500);
      }
    }

    // 6. Optional manual check trigger (for debugging)
    if (path === "/run-check" && request.method === "GET") {
      const result = await pollLiveScoresAndNews(env);
      return jsonRes(result);
    }

    return jsonRes({ ok: false, error: "Not found" }, 404);
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(pollLiveScoresAndNews(env));
  }
};
