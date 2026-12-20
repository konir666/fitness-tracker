# Fitness Tracker

Einfache Handy-App (PWA) zum Mitschreiben im Gym: Gerät, Übung, Wiederholungen (Soll / Ist) und Gewicht.

- **App:** läuft über GitHub Pages, kein eigener Server.
- **Daten:** liegen zuerst auf dem Handy (funktioniert offline) und werden mit `data.json` im privaten Repo `konir666/fitness-data` abgeglichen.

## Einrichten

1. App auf dem Handy öffnen: https://konir666.github.io/fitness-tracker/
2. In Chrome: Menü ⋮ → **Zum Startbildschirm hinzufügen**.
3. Token erstellen: https://github.com/settings/personal-access-tokens/new
   - Repository access: **Only select repositories** → `fitness-data`
   - Repository permissions → **Contents: Read and write**
4. In der App: **Übungen** → Zahnrad → Token einfügen → **Speichern & synchronisieren**.

## Dateien

`index.html`, `style.css`, `app.js` (die ganze Logik), `sw.js` (Offline-Cache), `manifest.webmanifest`. Kein Build-Schritt nötig.
