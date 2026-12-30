# NickelRun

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
5. In de app: Instellingen > Koppelen met Google Agenda. Er komt een eigen agenda "NickelRun". Scope: alleen agenda's die de app zelf maakt.

Apple Agenda: voeg je Google-account toe in iOS (Instellingen > Agenda > Accounts). De agenda "NickelRun" verschijnt dan ook daar en loopt automatisch mee.

## Garmin via Intervals.icu (aanbevolen)
1. Maak een gratis account op intervals.icu en koppel Garmin Connect: Instellingen > Verbindingen, vink **Geplande workouts uploaden** aan.
2. Kopieer je API-sleutel: Instellingen > Developer Settings.
3. In de app: Instellingen > Intervals.icu → Garmin, plak de sleutel. Daarna: Schema > **Stuur naar Intervals.icu**.

Trainingen gaan met één doeltempo per stap (Intervals.icu maakt er een bereik van via Snelheidsbereik) naar Intervals.icu en vandaar naar je horloge. Intervals.icu stuurt alleen de komende 7 dagen door; de rest volgt vanzelf. Wijzigt het schema, dan worden de trainingen bijgewerkt en weggevallen trainingen verwijderd. De sleutel staat alleen in de browser van dit toestel.

Dezelfde koppeling haalt ook je gelopen runs op (Garmin → Intervals.icu → app), telkens als je de app opent: met beste inspanningen en per stap je tempo naast het doel (Schema → training → Wat je liep).

## Schema aanpassen
- Per training (Schema → week → Aanpassen): verplaatsen binnen de week (staat er al een training, dan wisselen ze), rustig maken, korter (2/3), overslaan, of terug naar het origineel. Een gemiste training kun je dezelfde week nog inhalen op een vrije dag of alsnog overslaan (dan telt hij niet meer mee in het weektotaal). De app doet zelf een voorstel (`adviseMissed` in engine.js): hooguit één training per week inhalen, nooit twee zware dagen achter elkaar, overslaan bij hoge belasting, pijn of een wedstrijd binnen een week.
- Koppelen: vul bij Meer het adres van je partner in en stuur een uitnodiging (deelmenu of mail). De ander ziet na inloggen "Koppelen met ...?" en tikt op Ja.
- Samen lopen met je partner (Vandaag → Samen lopen, of bij een dag in de kalender): dag en afstand kiezen, de ander zegt ja of nee, daarna staat het bij allebei in het schema. De afstand samen is die van de kortste, het tempo dat van de langzaamste, nooit op een zware trainingsdag. Loopt via `nr_share` (veld `data.duo`), zonder wijziging in de database. Regels: `duoFit`, `setDuo`, `clearDuo` in engine.js.
- Samen een weekdoel (Vandaag → Samen): 90% van jullie geplande kilometers bij elkaar, ieder telt mee tot zijn eigen plan. Gehaald = allebei een kistje. Heeft de ander gelopen, dan kun je een high five geven.
- Per week: loopdagen aan/uit en de dag van de lange duurloop. Losse aanpassingen in die week vervallen dan.
- Blessure of rustiger aan (Schema): een periode met *Rustiger aan* (alles rustig, 75%), *Terugkomen na blessure* (helft, max 5 km) of *Rust*. Na rust of blessure van 5+ dagen is de week erna een rustige opbouw (80%, geen tempo).
- Overgeslagen? In de kalender staat op die dag *Overgeslagen* met een knop om hem terug te zetten.
- Op een andere dag gelopen dan gepland: open de training en tik bij *Op een andere dag gelopen?* op je loop. Die telt dan als deze training.
- Alles blijft gelden als het schema zich na een upload bijstelt, en gaat vanzelf mee naar Intervals.icu/Garmin en Google Agenda.

## Weervoorstel
Op de dag van een training staat op Vandaag het beste uur om te lopen (weer van Open-Meteo): zo min mogelijk regen, wind en vorst. Doordeweeks tussen 17 en 21 uur, in het weekend tussen 8 en 20 uur; met *Ook overdag* kijkt de app die dag naar de hele dag. De plek staat in `config.js` (`weer`).

Van donderdag tot en met zaterdag vergelijkt de app voor de lange duurloop zaterdag en zondag, over de hele duur van de loop. Is de andere dag duidelijk droger, dan kun je hem met één knop verplaatsen of wisselen; vanzelf verschuift er niets.

## Fietsen
Kalender → onderaan *Fietsen*: 1 of 2 ritten per week naast het loopschema, op tijd en hartslag. Drie weken iets langer, dan een rustige week. Zwaardere blokken alleen bij 2 ritten per week en nooit vlak voor of na een zware loop. Per rit: verplaatsen, overslaan of binnen (Zwift). Op Vandaag staat of je beter buiten of binnen fietst (regen, wind, gladheid, daglicht). Gereden ritten komen uit Intervals.icu of uit een `.fit`/`.tcx`-bestand. Geplande ritten gaan mee naar Intervals.icu (kenmerk `sr-bike-`; buiten `Ride` op hartslag, binnen `VirtualRide` op % FTP voor Zwift) en als hele dag naar Google Agenda. Alles staat in `profile.bike`, los van het loopschema.

## Analyse en score
Elke gelopen training krijgt een score van 0 tot 100 met korte feedback (Schema → training → Analyse, en op Overzicht de laatste training):
35% afstand t.o.v. gepland, 65% tempo. Tempo wordt per stap beoordeeld als je de training op je horloge als workout start (rondes = stappen); anders alleen bij rustige en lange lopen op het gemiddelde tempo. Bij rustige lopen kost een gemiddelde hartslag boven 82% van je max punten. Flink korter dan gepland (onder ~75%) scoort nooit 'goed'.

## Garmin via USB (zonder Intervals.icu)
Workouts gaan als `.fit` via USB naar het horloge (zie LEESMIJ in de zip die de app maakt).

## Testen
`node --test test/*.test.js` controleert de regels van het schema (verplaatsen, overslaan, koppelen, belasting). Geen installatie nodig.

## Opbouw
`engine.js` (schema-motor), `core-wasm.js` (Rust-rekenkern, broncode in `stokvis-core/`), `bike.js` (fietsritten), `fit.js` (bestandslezers), `gcal.js` (agenda), `intervals.js` (Intervals.icu/Garmin), `app.js` (scherm), `sw.js` (offline).
