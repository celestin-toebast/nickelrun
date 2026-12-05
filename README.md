# StokvisRunning

Hardloopschema's op basis van je Garmin-data. Een installeerbare webapp (PWA): werkt offline, bewaart alle data alleen op je eigen toestel.

## Online zetten (GitHub Pages)
Repo > Settings > Pages > Deploy from branch > `main` / root. De app staat dan op `https://<gebruiker>.github.io/<repo>/`.

## Op je telefoon
- iPhone (Safari): Deel-knop > Zet op beginscherm.
- Android (Chrome): menu > App installeren.

## Google Agenda-koppeling (eenmalig instellen)
1. Google Cloud Console: nieuw project, daar de **Google Calendar API** aanzetten.
2. OAuth-toestemmingsscherm: type Extern, status Testen, voeg jezelf en je trainingsmaatje toe als testgebruiker.
3. Referenties > OAuth-client-ID > Webtoepassing. Bij Geautoriseerde JavaScript-bronnen: `https://<gebruiker>.github.io`.
4. Zet de client-ID in `config.js` (`googleClientId`) en commit. Of plak hem per toestel in Instellingen.
5. In de app: Instellingen > Koppelen met Google Agenda. Er komt een eigen agenda "StokvisRunning". Scope: alleen agenda's die de app zelf maakt.

Apple Agenda: voeg je Google-account toe in iOS (Instellingen > Agenda > Accounts). De agenda "StokvisRunning" verschijnt dan ook daar en loopt automatisch mee.

## Garmin
Garmin Connect accepteert geen workout-bestanden. Workouts gaan als `.fit` via USB naar het horloge (zie LEESMIJ in de zip die de app maakt).

## Opbouw
`engine.js` (schema-motor), `core-wasm.js` (Rust-rekenkern, broncode in `stokvis-core/`), `fit.js` (bestandslezers), `gcal.js` (agenda), `app.js` (scherm), `sw.js` (offline).
