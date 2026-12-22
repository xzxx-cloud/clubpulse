const CACHE_NAME = "clubpulse-v12";
const DB_NAME = "clubpulse_bg_db";
const STORE_NAME = "kv";
const TRANSFER_RE = /transfer|sign|bid|loan|contract|target|deal|window|move|join/i;
const INJURY_RE = /injur|fit|fitness|return|sidelined|blow|knock|scan|team news|doubt|suspend/i;

const EMBEDDED_BADGE_B64 = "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";
function buildBadgeResponse() {
  const bin = atob(EMBEDDED_BADGE_B64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Response(bytes, {
    headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=31536000" }
  });
}

/* =============================================
   INDEXEDDB STATE BRIDGE (Persists when app is closed)
   ============================================= */
function openBgDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(key) {
  try {
    const db = await openBgDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function idbSet(key, val) {
  try {
    const db = await openBgDb();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(val, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch {}
}

function normKey(name) {
  return String(name || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
}

function httpsUrl(u) {
  return u ? String(u).replace(/^http:\/\//i, "https://") : "";
}

function formatYYYYMMDD(d) {
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
}

async function fetchJsonTimeout(url, ms = 8000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/* =============================================
   INSTALL, ACTIVATE & NETWORK-FIRST CACHE
   ============================================= */
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(async (cache) => {
        await cache.addAll(["./", "./index.html", "./manifest.json", "./icon-192.png"]).catch(() => {});
        await cache.put("./badge-96.png", buildBadgeResponse()).catch(() => {});
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.endsWith("/badge-96.png") || url.pathname === "/badge-96.png") {
    event.respondWith(
      fetch(event.request)
        .then((res) => (res && res.ok ? res : buildBadgeResponse()))
        .catch(() => buildBadgeResponse())
    );
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.status === 200) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});

/* =============================================
   NOTIFICATION DISPLAY & TAP-TO-OPEN HANDLER
   ============================================= */
function showClubNotif(title, body, iconUrl, tag, targetUrl) {
  return self.registration.showNotification(title, {
    body: body || "",
    icon: httpsUrl(iconUrl) || "./icon-192.png",
    badge: "./badge-96.png",
    tag: tag || undefined,
    renotify: Boolean(tag),
    vibrate: [120, 60, 120],
    data: { url: targetUrl || "./" }
  });
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "./";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
    })
  );
});

/* =============================================
   BACKGROUND POLLING ENGINE (Runs when app is closed via Android Periodic Sync)
   ============================================= */
async function runBackgroundCheck() {
  const state = await idbGet("app_state");
  if (!state || !state.notificationsOn) return;
  const followed = Array.isArray(state.followedClubs) ? state.followedClubs : [];
  if (followed.length === 0) return;

  const alertsMap = state.clubAlertsMap || {};
  const snapshot = { ...(state.liveMatchSnapshot || {}) };
  const seenNews = new Set(Array.isArray(state.seenIds) ? state.seenIds : []);
  const getAlerts = (name) => ({
    enabled: true, kickoff: true, goals: true, fulltime: true, news: true, transfers: true, injuries: true,
    ...(alertsMap[normKey(name)] || {})
  });

  // 1. Check live matches for today across followed clubs' leagues + UEFA comps
  const leaguesSet = new Set(["uefa.champions", "uefa.europa"]);
  followed.forEach((c) => { if (c.league) leaguesSet.add(c.league); });
  const ymd = formatYYYYMMDD(new Date());

  for (const lg of leaguesSet) {
    const data = await fetchJsonTimeout(`https://site.api.espn.com/apis/site/v2/sports/soccer/${lg}/scoreboard?dates=${ymd}`, 7500);
    if (!data || !Array.isArray(data.events)) continue;
    const lgName = (data.leagues && data.leagues[0] && data.leagues[0].name) || lg;

    for (const ev of data.events) {
      const comp = ev.competitions && ev.competitions[0];
      const comps = (comp && comp.competitors) || [];
      if (comps.length < 2) continue;

      const matchedClubs = followed.filter((fc) => {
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

      const home = comps.find((c) => c.homeAway === "home") || comps[0];
      const away = comps.find((c) => c.homeAway === "away") || comps[1];
      const st = (comp && comp.status && comp.status.type) || {};
      const stState = st.state || "pre";
      const scoreStr = `${home.score ?? "0"}-${away.score ?? "0"}`;
      const prev = snapshot[ev.id];
      snapshot[ev.id] = { state: stState, scoreStr };

      if (!prev) continue;
      const hName = (home.team && (home.team.shortDisplayName || home.team.displayName)) || "Home";
      const aName = (away.team && (away.team.shortDisplayName || away.team.displayName)) || "Away";

      for (const fc of matchedClubs) {
        const cfg = getAlerts(fc.name);
        if (!cfg.enabled) continue;
        if (prev.state === "pre" && stState === "in" && cfg.kickoff) {
          await showClubNotif(`Kickoff · ${fc.short || fc.name}`, `${hName} vs ${aName} is underway!`, fc.logo, `ko_${ev.id}`);
        } else if (stState === "in" && prev.scoreStr !== scoreStr && cfg.goals) {
          await showClubNotif(`GOAL! ${hName} ${home.score ?? "0"} - ${away.score ?? "0"} ${aName}`, `${st.shortDetail || "LIVE"} · ${lgName}`, fc.logo, `goal_${ev.id}_${scoreStr}`);
        } else if (prev.state === "in" && stState === "post" && cfg.fulltime) {
          await showClubNotif(`Full Time · ${hName} ${home.score ?? "0"} - ${away.score ?? "0"} ${aName}`, lgName, fc.logo, `ft_${ev.id}`);
        }
      }
    }
  }

  // 2. Check latest ESPN news for up to 4 followed clubs
  let newsSent = 0;
  for (const fc of followed.slice(0, 4)) {
    const cfg = getAlerts(fc.name);
    if (!cfg.enabled || (!cfg.news && !cfg.transfers && !cfg.injuries)) continue;
    if (!fc.league || !fc.espnId) continue;

    const data = await fetchJsonTimeout(`https://site.api.espn.com/apis/site/v2/sports/soccer/${fc.league}/news?team=${fc.espnId}&limit=5`, 7500);
    if (!data || !Array.isArray(data.articles)) continue;

    for (const a of data.articles) {
      const sid = "espn_" + (a.id || (a.links && a.links.web && a.links.web.href));
      if (!sid || seenNews.has(sid)) continue;
      seenNews.add(sid);
      if (newsSent >= 2) continue;

      const txt = `${a.headline || ""} ${a.description || ""}`;
      let tag = "";
      if (TRANSFER_RE.test(txt) && cfg.transfers) tag = "Transfer Alert";
      else if (INJURY_RE.test(txt) && cfg.injuries) tag = "Injury Update";
      else if (cfg.news) tag = "Club News";

      if (tag) {
        await showClubNotif(`${fc.short || fc.name} · ${tag}`, a.headline || "New club update", fc.logo, `news_${sid}`);
        newsSent++;
      }
    }
  }

  await idbSet("app_state", {
    ...state,
    liveMatchSnapshot: snapshot,
    seenIds: Array.from(seenNews).slice(-240),
    lastBgCheckTs: Date.now()
  });
}

/* Periodic Background Sync (Android Chrome Installed PWA) */
self.addEventListener("periodicsync", (event) => {
  if (event.tag === "clubpulse-bg-sync") {
    event.waitUntil(runBackgroundCheck());
  }
});

/* One-off Background Sync fallback */
self.addEventListener("sync", (event) => {
  if (event.tag === "clubpulse-bg-sync") {
    event.waitUntil(runBackgroundCheck());
  }
});

/* Real 24/7 Web Push handler (Cloudflare Worker -> FCM -> Android) */
self.addEventListener("push", (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch {
    payload = { title: "ClubPulse Update", body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    showClubNotif(
      payload.title || "ClubPulse Update",
      payload.body || "Tap to open ClubPulse",
      payload.icon || "./icon-192.png",
      payload.tag,
      payload.url || "./"
    )
  );
});

/* Automatically re-register if Android/Chrome rotates the push subscription */
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil((async () => {
    const state = await idbGet("app_state");
    if (!state || !state.pushWorkerUrl || !event.newSubscription) return;
    try {
      await fetch(`${String(state.pushWorkerUrl).replace(/\/+$/, "")}/subscribe`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subscription: event.newSubscription.toJSON(),
          followedClubs: state.followedClubs || [],
          clubAlertsMap: state.clubAlertsMap || {}
        })
      });
    } catch {}
  })());
});

/* State Sync Messages from index.html */
self.addEventListener("message", (event) => {
  const msg = event.data || {};
  if (msg.type === "SYNC_STATE") {
    event.waitUntil(
      (async () => {
        const prev = (await idbGet("app_state")) || {};
        await idbSet("app_state", {
          ...prev,
          followedClubs: msg.followedClubs || prev.followedClubs || [],
          clubAlertsMap: msg.clubAlertsMap || prev.clubAlertsMap || {},
          liveMatchSnapshot: { ...(prev.liveMatchSnapshot || {}), ...(msg.liveMatchSnapshot || {}) },
          seenIds: Array.from(new Set([...(prev.seenIds || []), ...(msg.seenIds || [])])).slice(-240),
          notificationsOn: Boolean(msg.notificationsOn),
          pushWorkerUrl: msg.pushWorkerUrl !== undefined ? msg.pushWorkerUrl : (prev.pushWorkerUrl || "")
        });
      })()
    );
  } else if (msg.type === "RUN_BG_CHECK_NOW") {
    event.waitUntil(runBackgroundCheck());
  } else if (msg.type === "TEST_SW_NOTIF") {
    event.waitUntil(
      showClubNotif(
        msg.title || "ClubPulse Background Ready",
        msg.body || "Notification icon & background worker verified!",
        msg.icon || "./icon-192.png",
        "cp_test"
      )
    );
  }
});
