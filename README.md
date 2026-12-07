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

## Garmin via Intervals.icu (aanbevolen)
1. Maak een gratis account op intervals.icu en koppel Garmin Connect: Instellingen > Verbindingen, vink **Geplande workouts uploaden** aan.
2. Kopieer je API-sleutel: Instellingen > Developer Settings.
3. In de app: Instellingen > Intervals.icu → Garmin, plak de sleutel. Daarna: Schema > **Stuur naar Intervals.icu**.

Trainingen gaan met tempodoel (bereik per stap) naar Intervals.icu en vandaar naar je horloge. Intervals.icu stuurt alleen de komende 7 dagen door; de rest volgt vanzelf. Wijzigt het schema, dan worden de trainingen bijgewerkt en weggevallen trainingen verwijderd. De sleutel staat alleen in de browser van dit toestel.

## Garmin via USB (zonder Intervals.icu)
Workouts gaan als `.fit` via USB naar het horloge (zie LEESMIJ in de zip die de app maakt).

## Opbouw
`engine.js` (schema-motor), `core-wasm.js` (Rust-rekenkern, broncode in `stokvis-core/`), `fit.js` (bestandslezers), `gcal.js` (agenda), `intervals.js` (Intervals.icu/Garmin), `app.js` (scherm), `sw.js` (offline).
