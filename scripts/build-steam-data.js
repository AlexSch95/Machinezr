#!/usr/bin/env node
/**
 * machinezr — Steam-Daten-Builder
 * ─────────────────────────────────────────────
 * Läuft bei jedem Netlify-Deploy (Build Command) und schreibt
 * assets/steam-data.json mit Profil-, Spiel- und Achievement-Daten.
 *
 * Benötigt: STEAM_API_KEY als Environment-Variable (Netlify Env Var)
 * Optional: STEAM_VANITY (Standard: "Machinezrr"), STEAM_GAME_LIMIT
 *
 * Kein npm-Package nötig — nutzt nur Node built-ins.
 */

const fs = require('fs');
const path = require('path');

const API = 'https://api.steampowered.com';
const KEY = process.env.STEAM_API_KEY || '';
const VANITY = process.env.STEAM_VANITY || 'Machinezrr';
// Wie viele (am meisten gespielte) Spiele für Achievement-Check herangezogen werden.
// Höher = genauere 100%-Erkennung, aber längere Build-Zeit (1 API-Call pro Spiel).
const GAME_LIMIT = Number(process.env.STEAM_GAME_LIMIT || 60);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Kleiner fetch-Wrapper mit Timeout & Retry */
async function steamCall(url, retries = 2) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 15000);
      const res = await fetch(url, { signal: ctrl.signal });
      clearTimeout(timer);
      if (!res.ok) {
        if (res.status === 429) await sleep(1500);
        throw new Error(`HTTP ${res.status} für ${url}`);
      }
      return await res.json();
    } catch (err) {
      if (attempt === retries) throw err;
      await sleep(attempt * 800);
    }
  }
}

function fail(status, message) {
  const data = {
    status,
    message,
    generatedAt: new Date().toISOString(),
  };
  writeJson(data);
  console.error(`[steam-builder] ${message}`);
}

function writeJson(data) {
  const out = path.join(__dirname, '..', 'assets', 'steam-data.json');
  fs.writeFileSync(out, JSON.stringify(data, null, 2));
  console.log(`[steam-builder] ✅ assets/steam-data.json geschrieben (${fs.statSync(out).size} bytes)`);
}

/** ICON-URL aus dem API-Hash bauen */
function iconUrl(appid, hash) {
  return hash ? `https://media.steampowered.com/steamcommunity/public/images/apps/${appid}/${hash}.jpg` : '';
}

async function main() {
  if (!KEY) {
    fail('no-config', 'Keine STEAM_API_KEY gesetzt. Setze sie als Env-Variable in Netlify, dann neu deployen.');
    return;
  }

  console.log(`[steam-builder] Start — Profil "${VANITY}", Key ${KEY.slice(0, 4)}… (limitiert: ${GAME_LIMIT} Spiele)`);

  // 1) Vanity-URL → SteamID (fehler-tolerante Suche)
  let steamid = '';
  try {
    const r = await steamCall(`${API}/ISteamUser/ResolveVanityURL/v0001/?key=${KEY}&vanityurl=${encodeURIComponent(VANITY)}`);
    const resp = r?.response;
    if (resp?.success === 1 && resp.steamid) steamid = resp.steamid;
    else if (resp?.success === 42) {
      // Keine solche Vanity — fallback: SteamID direkt als Nummer versuchen
      if (/^\d{17}$/.test(VANITY)) steamid = VANITY;
      else fail('error', `Vanity "${VANITY}" nicht gefunden. Nutze STEAM_VANITY mit deiner SteamID64.`);
    }
  } catch (err) {
    fail('error', `ResolveVanityURL Fehler: ${err.message}`);
    return;
  }
  if (!steamid) return;
  console.log(`[steam-builder] SteamID: ${steamid}`);

  // 2) Profil-Daten
  let profile = {};
  try {
    const s = await steamCall(`${API}/ISteamUser/GetPlayerSummaries/v0002/?key=${KEY}&steamids=${steamid}`);
    const p = s?.response?.players?.[0];
    if (p) {
      profile = {
        name: p.personaname,
        avatar: p.avatarfull,
        url: p.profileurl,
        online: p.personastate >= 1 ? (p.gameextrainfo || 'online') : 'offline',
      };
    }
  } catch (err) {
    console.warn(`[steam-builder] GetPlayerSummaries Fehler: ${err.message}`);
  }

  // 3) Level
  let level = 0;
  try {
    const l = await steamCall(`${API}/IPlayerService/GetSteamLevel/v1/?key=${KEY}&steamid=${steamid}`);
    level = l?.response?.player_level || 0;
  } catch (err) {
    console.warn(`[steam-builder] GetSteamLevel Fehler: ${err.message}`);
  }

  // 4) Owned Games
  let owned = { games: [], count: 0, playtime: 0 };
  try {
    const g = await steamCall(
      `${API}/IPlayerService/GetOwnedGames/v0001/?key=${KEY}&steamid=${steamid}&include_appinfo=1&include_played_free_games=1`
    );
    const resp = g?.response;
    owned.games = resp?.games || [];
    owned.count = resp?.game_count || owned.games.length;
    owned.playtime = owned.games.reduce((sum, x) => sum + (x.playtime_forever || 0), 0);
  } catch (err) {
    console.warn(`[steam-builder] GetOwnedGames Fehler: ${err.message}`);
  }
  console.log(`[steam-builder] ${owned.count} Spiele im Bibliothek`);

  // Sortierung nach Spielzeit, Top-Games relevant für 100%-Suche
  owned.games.sort((a, b) => (b.playtime_forever || 0) - (a.playtime_forever || 0));
  const scanGames = owned.games.slice(0, GAME_LIMIT);

  // 5) Achievements (pro Spiel ein Call, seriell um Netz sauber zu halten)
  const games = [];
  let perfectGames = [];
  let totalAchievements = 0;

  for (let idx = 0; idx < scanGames.length; idx++) {
    const g = scanGames[idx];
    const appid = g.appid;
    let stats = null;
    try {
      const r = await steamCall(
        `${API}/ISteamUserStats/GetPlayerAchievements/v0001/?appid=${appid}&key=${KEY}&steamid=${steamid}`
      );
      const ps = r?.playerstats;
      if (ps?.success && ps.achievements?.length) {
        const total = ps.achievements.length;
        const unlocked = ps.achievements.filter((a) => a.achieved === 1).length;
        stats = { total, unlocked, percent: Math.round((unlocked / total) * 100) };
      }
    } catch (err) {
      // Spiel ohne Achievement-Unterstützung / Stats privat — ignorieren
      console.warn(`[steam-builder] #${appid} ohne Stats (${err.message})`);
    }

    const entry = {
      appid,
      name: g.name,
      icon: iconUrl(appid, g.img_icon_url),
      logo: g.img_logo_url ? iconUrl(appid, g.img_logo_url) : '',
      playtimeHours: Math.round((g.playtime_forever || 0) / 60),
      achievements: stats || { total: 0, unlocked: 0, percent: 0 },
      isPerfect: false,
    };
    if (stats) {
      totalAchievements += stats.unlocked;
      if (stats.percent === 100) {
        entry.isPerfect = true;
        perfectGames.push(entry);
      }
    }
    games.push(entry);
    if (idx % 10 === 0) console.log(`[steam-builder] … ${idx + 1}/${scanGames.length}`);
    await sleep(150); // leichtes Pacing gegen Rate-Limit
  }

  // 6) Recently played (2 Wochen)
  let recentlyPlayed = [];
  try {
    const r = await steamCall(`${API}/IPlayerService/GetRecentlyPlayedGames/v0001/?key=${KEY}&steamid=${steamid}`);
    recentlyPlayed = (r?.response?.games || []).map((g) => ({
      appid: g.appid,
      name: g.name,
      icon: iconUrl(g.appid, g.img_icon_url),
      playtime2weeksHours: Math.round((g.playtime_2weeks || 0) / 60),
    }));
  } catch (err) {
    console.warn(`[steam-builder] GetRecentlyPlayedGames Fehler: ${err.message}`);
  }

  // Platzhalter-Icon beim Avatar deaktivieren
  const data = {
    status: 'ok',
    generatedAt: new Date().toISOString(),
    profile: { ...profile, level },
    totals: {
      games: owned.count,
      playtimeHours: Math.round(owned.playtime / 60),
      achievements: totalAchievements,
      perfectCount: perfectGames.length,
    },
    recentlyPlayed,
    games,
    perfectGames,
  };

  writeJson(data);
  console.log(`[steam-builder] 🏆 ${perfectGames.length} Spiele mit 100% erkannt`);
}

main().catch((err) => {
  fail('error', `Unerwarteter Fehler: ${err.message}`);
});