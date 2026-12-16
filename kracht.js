/* NickelRun — kracht. Twee gescheiden onderdelen:
   1. Avondroutine: core en stabiliteit voor het slapen, op een mat naast je bed, zonder spullen. Rustig, niet zwaar.
   2. Sportschool: twee voorbeeldtrainingen (1 en 2), puur ter info, niet gepland en niet bijgehouden.
   Ruggenvriendelijk: neutrale rug, geen sit-ups, geen draaien met gewicht. Pijnregel: tijdens een oefening hooguit 3 op 10,
   en de volgende ochtend weer op je normale niveau. Geen eigen data in dit bestand. */
(function (root) {
  'use strict';

  var AVOND = {
    id: 'AV', title: 'Avondroutine', min: 10,
    lead: 'Core en stabiliteit voor het slapen, op een mat naast je bed. Rustig tempo, rustig ademen: je moet er niet wakker van worden. 4 avonden per week is het doel, 3 is genoeg. Vaker mag, maar levert weinig extra op.',
    ex: [
      { n: 'Dead bug', d: '2 × 8 per kant', how: 'Op je rug, knieën boven je heupen op 90°, armen recht omhoog. Laat tegelijk één arm en het tegenovergestelde been langzaam zakken, zonder dat je onderrug van de mat komt. Adem uit tijdens het zakken. Zwaarder: benen verder strekken.' },
      { n: 'Bird-dog', d: '2 × 6 per kant, 5 sec vast', how: 'Op handen en knieën, rug vlak. Strek één arm en het tegenovergestelde been tot ze in lijn met je rug zijn en houd 5 seconden vast. Je heupen blijven recht, niet kantelen of hol trekken.' },
      { n: 'Zijplank', d: '2× per kant (4 keer), 20–40 sec', t: [20, 30, 40], sides: true, how: 'Links, rechts, links, rechts: dus 4 keer in totaal. De stopwatch doet één ronde per keer, met wissel van kant. Elleboog onder je schouder. Begin met gebogen knieën, later met gestrekte benen. Til je heup tot je lichaam één lijn is. Niet inzakken, niet draaien.' },
      { n: 'Bilbrug', d: '2 × 12, 2 sec bovenaan', how: 'Op je rug, voeten op heupbreedte. Duw door je hielen en til je bekken tot schouder, heup en knie één lijn zijn. Knijp je billen aan, trek je rug niet hol. Zwaarder: op één been, 2 × 8 per kant.' },
      { n: 'Zijwaarts been heffen', d: '2 × 12 per kant', how: 'Op je zij, onderste knie gebogen voor steun, bovenste been gestrekt in lijn met je romp. Til het bovenste been rustig op tot iets boven heuphoogte, tenen naar voren (niet naar boven draaien), en laat het langzaam zakken. Je bekken blijft stil. Je voelt het aan de zijkant van je bil.' },
      { n: 'Plank', d: '2 keer, 20–40 sec', t: [20, 30, 40], how: 'Ellebogen onder je schouders, lichaam recht van hoofd tot hiel. Span buik en billen aan. Stop zodra je onderrug gaat zakken.' }
    ]
  };

  var WARMUP = 'Warming-up (5 min): kat-koe × 10, open book × 8 per kant, 90/90-heupwissels × 8, heupbuigerstretch 2 × 30 sec per kant.';

  var GYM = [
    {
      id: 'G1', title: 'Sportschool 1', min: 45,
      lead: 'Benen, heupen en leren tillen vanuit je heupen. Eindig elke set met nog 2 herhalingen in de tank. Lukt alles netjes, doe de volgende keer iets meer gewicht.',
      ex: [
        { n: 'Goblet squat naar een bankje', d: '3 × 8', how: 'Dumbbell of kettlebell voor je borst, zak gecontroleerd tot je zacht het bankje raakt en kom weer omhoog. Knieën in de richting van je tenen, rug lang.' },
        { n: 'Roemeense deadlift (dumbbells)', d: '3 × 8', how: 'Knieën licht gebogen, duw je billen naar achteren en laat de dumbbells langs je benen zakken tot je de achterkant van je benen voelt. Je rug blijft lang, niet bol. Begin licht of met een stok; laat de techniek liefst één keer door een fysio checken.' },
        { n: 'Split squat', d: '3 × 8 per been', how: 'Eén voet voor, één achter. Zak recht naar beneden tot je achterste knie net boven de grond is. Je romp blijft rechtop.' },
        { n: 'Kuitheffen op één been', d: '3 × 12 per been', how: 'Op de rand van een trede, zak langzaam onder het niveau van de trede en kom helemaal op je tenen. Goed tegen scheenbeenklachten.' },
        { n: 'Suitcase carry', d: '3 × 30 m per kant', how: 'Zware dumbbell of kettlebell in één hand, rechtop lopen zonder naar die kant te hangen. Wissel van hand.' }
      ]
    },
    {
      id: 'G2', title: 'Sportschool 2', min: 45,
      lead: 'Bilspieren, rugstrekkers en weerstand tegen draaien. Eindig elke set met nog 2 herhalingen in de tank.',
      ex: [
        { n: 'Hip thrust', d: '3 × 10', how: 'Schouders tegen een bank, stang of dumbbell op je heupen. Duw je heupen omhoog tot je lichaam van schouder tot knie recht is, knijp je billen 1 sec aan. Trek je rug niet hol.' },
        { n: 'Step-up op een bank', d: '3 × 8 per been', how: 'Kniehoogte. Duw je af met het been op de bank, niet met het been op de grond. Gecontroleerd terug.' },
        { n: 'Rugstrekken op 45°-bank', d: '3 × 10', how: 'Heupen op het kussen. Laat je romp rustig zakken en kom omhoog tot je lichaam recht is, niet verder (niet overstrekken). Rug lang, beweging vanuit je heupen.' },
        { n: 'Pallof press', d: '3 × 10 per kant', how: 'Kabel of elastiek op borsthoogte, zijwaarts ervan staan. Duw je handen recht voor je uit en weer terug zonder dat je romp meedraait.' },
        { n: 'Beenpers (beperkt bereik)', d: '3 × 10', how: 'Ga niet dieper dan het punt waarop je bekken van de rugleuning kantelt. Daar buigt je onderrug onder zware belasting.' }
      ]
    }
  ];

  var AVOID = 'Voorlopig vermijden: sit-ups en crunches met gewicht, Russian twists of draaien met gewicht, zwaar en snel buigen onder belasting (good mornings, Jefferson curls), en achteroverbuigen tot het uiterste.';
  var NOTE = 'Pijnregel: tijdens een oefening hooguit 3 op 10, en de volgende ochtend weer op je normale niveau. Anders de volgende keer lichter. Pijn die uitstraalt, tintelingen of klachten die erger worden: sla die oefening over en laat het door je fysio beoordelen.';

  root.LCKracht = { AVOND: AVOND, GYM: GYM, WARMUP: WARMUP, AVOID: AVOID, NOTE: NOTE, ROUTINES: [AVOND].concat(GYM) };
})(typeof window !== 'undefined' ? window : this);
