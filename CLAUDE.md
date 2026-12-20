# Fitness Tracker – Regeln für Änderungen

## Versionierung (SemVer, vom Nutzer vorgegeben)

Startversion ist **1.0.0**. Bei **jeder** Änderung an der App die Version erhöhen:

- **Kleine Änderung** (Fix, Text, Layout-Detail): nur die letzte Zahl, z. B. 1.0.0 → 1.0.1
- **Größere Änderung** (neue Funktion, neuer Bildschirm): die mittlere Zahl, letzte auf 0, z. B. 1.0.3 → 1.1.0
- **Neue Hauptversion** (2.0.0 …) **nur, wenn der Nutzer es ausdrücklich sagt.**

Die Version steht an drei Stellen, beide immer gleich ändern:

1. `version.js` → `APP_VERSION = 'x.y.z'`
2. `sw.js` → `VERSION = 'ft-x.y.z'` (neuer Cache, damit das Update auf dem Handy ankommt)
3. `index.html` → `?v=x.y.z` hinter `style.css`, `version.js` und `app.js` (verhindert, dass alte und neue Dateien gemischt werden)

Dazu einen Eintrag oben in `CHANGELOG.md`.

## Tests

- Vor jedem PR laufen lassen: `cd tests && npm install && npm test` (Headless Chrome im Handyformat, Chrome-Pfad notfalls über `CHROME_PATH`).
- GitHub Actions führt sie bei jedem PR und jedem Push auf `main` aus (`.github/workflows/tests.yml`).
- Neue Funktion → passenden Test in `tests/app.test.js` ergänzen.

## Sonst

- Reines HTML/CSS/JS ohne Build-Schritt, Texte auf Deutsch, Dark-Gym-Design (siehe `style.css`).
- Datenformat in `data.json` muss abwärtskompatibel bleiben (neue Felder optional).
