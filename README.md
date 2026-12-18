# machinezr v2

Gamer, Coder, Bastler — **Steam-Profil-Homepage** mit eigenem Design.
Zeigt live (beim Deploy) deine Steam-Daten: Level, Bibliothek, Spielzeit,
Achievements und die **100%-Halle** (alle Games, die du komplett durchgeprügelt hast).

> 🔒 Der Steam API-Key bleibt im Netlify-Server. Kein Key im Frontend-Code.

## Wie es funktioniert

```
index.html              ← Startseite (neues Steam-Design, rendert steam-data.json)
404.html                ← Eigene 404-Seite (neues Design)
assets/steam-data.json  ← WIRD BEIM BUILD GENERIERT (nicht von Hand editieren!)
assets/img/             ← Bilder (Logo etc.)
legacy/                 ← Alte Version v1 (läuft noch: /legacy) 🕰️
scripts/build-steam-data.js ← Build-Skript: Steam API → steam-data.json
package.json            ← Definiert `npm run build`
netlify.toml            ← Netlify-Konfig (Build-Command + Env-Doku)
```

### Datenfluss

```
Netlify Deploy
    │  (Build Command: `node scripts/build-steam-data.js`)
    ▼
scripts/build-steam-data.js
    │   liest STEAM_API_KEY (Env Var), zieht Steam-Daten
    ▼
assets/steam-data.json      ← statisch, keine API-Calls im Browser
    ▼
index.html rendert dein Profil & Achievement-Stand
```

**Wichtig:** Die Daten sind ein *Snapshot vom Deploy*. Neue Achievements siehst du erst nach einem Re-Deploy (oder Netlify "Trigger deploy"). Kein Problem, einfach neuen Deploy starten.

## 1. Steam API-Key besorgen

1. Auf <https://steamcommunity.com/dev/apikey> einloggen (Steam-Account)
2. Domain (z. B. `https://machinezr.netlify.app`) + API-Key anfordern
3. Key kopieren — das ist dein `STEAM_API_KEY`

## 2. Key in Netlify eintragen (wichtig!)

1. Auf [Netlify](https://netlify.com) → dein Site → **Site configuration**
2. → **Environment variables** → **Add a variable**
3. **Key:** `STEAM_API_KEY`
4. **Value:** deinen API-Key einfügen
5. **Save** → **Trigger deploy** → dein Build läuft mit Key
6. Fertig! Unter `https://deine-site.netlify.app` stehen jetzt deine Steam-Daten.

> ⚠️ **NICHT** den Key in `netlify.toml` oder im Code eintragen — das wäre öffentlich im Repo sichtbar!

### Optionale Env-Vars

| Variable | Zweck | Standard |
|---|---|---|
| `STEAM_VANITY` | Andere SteamID/vanity nutzen | `Machinezrr` |
| `STEAM_GAME_LIMIT` | Wie viele Spiele für die 100%-Suche geprüft werden (höher = genauer, langsamer Build) | `60` |

## 3. Lokales Testen

```bash
set STEAM_API_KEY=DEIN_KEY   # cmd
# oder: $env:STEAM_API_KEY="DEIN_KEY"  (PowerShell)

npm run build
```

Dann einfach `index.html` im Browser öffnen — ohne Key schreibt das Skript einen
graceful fallback (die Seite zeigt dann eine saubere Fehlermeldung, kein Crash).

## Legacy v1 🕰️

Die alte Version ist unter `legacy/` archiviert und läuft unter:
`https://deine-site.netlify.app/legacy/`

## Deployment (Netlify)

1. Repo auf GitHub pushen: `git push origin main`
2. Im Netlify-Dashboard: **"Add new site" → "Import an existing project"**
3. GitHub verbinden und das Repo auswählen
4. Build läuft automatisch mit dem Build-Command aus `netlify.toml` (kein npm-Install nötig)
5. Env-Var `STEAM_API_KEY` setzen (siehe oben) → **Trigger deploy**

👉 Live unter: `https://machinezr.netlify.app` (oder eigener Domain)

## Lizenz

MIT — mach damit was du willst 🤘