/* NickelRun — kracht: core, rug en heupen. Vaste oefeningen, geen eigen data in dit bestand. */
(function (root) {
  'use strict';
  // Rustige, ruggenvriendelijke oefeningen: neutrale rug, geen zware buiging, geen rotatie onder belasting.
  var ROUTINES = [
    {
      id: 'A', title: 'Core en rug', min: 12, lead: 'Stabiliteit voor romp en onderrug. Twee rondes, rustig en gecontroleerd.',
      ex: [
        { n: 'Dead bug', d: '2 × 8 per kant', how: 'Op je rug, knieën boven de heupen op 90°, armen recht omhoog. Laat tegelijk één arm en het tegenovergestelde been langzaam zakken zonder dat je onderrug van de mat komt. Terug en wissel. Adem uit tijdens het zakken.' },
        { n: 'Bird-dog', d: '2 × 8 per kant, 3 sec vast', how: 'Op handen en knieën, rug vlak. Strek één arm en het tegenovergestelde been tot ze in lijn met je rug zijn. Heupen blijven recht, niet kantelen of hol trekken.' },
        { n: 'Zijplank', d: '2 × 20–30 sec per kant', how: 'Elleboog onder je schouder, knieën gebogen (makkelijker) of benen gestrekt. Til je heup tot je lichaam één lijn is. Niet inzakken, niet draaien.' },
        { n: 'Bilbrug', d: '2 × 12, 2 sec bovenaan', how: 'Op je rug, voeten op heupbreedte. Duw door je hielen, til je bekken tot schouder, heup en knie in één lijn zijn. Knijp je billen, trek je rug niet hol.' },
        { n: 'Plank', d: '2 × 20–40 sec', how: 'Ellebogen onder je schouders, lichaam recht van hoofd tot hiel. Span je buik en billen aan. Stop zodra je onderrug gaat zakken.' }
      ]
    },
    {
      id: 'B', title: 'Heupen en mobiliteit', min: 12, lead: 'Soepele, sterke heupen. Dit mag ook op een dag na een rustige loop.',
      ex: [
        { n: 'Heupbuigerstretch (half geknield)', d: '2 × 30–45 sec per kant', how: 'Eén knie op de grond (zacht ondergelegd), andere voet voor je. Span de billen van het geknielde been aan en schuif je heup licht naar voren. Rug rechtop, niet hol. Je voelt rek aan de voorkant van de heup.' },
        { n: 'Zijliggende beenlift', d: '2 × 12 per kant', how: 'Op je zij, onderste been gebogen. Til het bovenste been recht omhoog en iets naar achteren, tot net boven heuphoogte. Bekken blijft stil, niet naar achteren rollen.' },
        { n: 'Clamshell', d: '2 × 12 per kant', how: 'Op je zij, knieën gebogen, voeten op elkaar. Open de bovenste knie als een schelp zonder dat je bekken meedraait. Met een elastiek om je knieën is het zwaarder.' },
        { n: 'Fire hydrant', d: '2 × 10 per kant', how: 'Op handen en knieën. Til één knie zijwaarts omhoog, bekken stil, rug vlak. Rustig terug.' },
        { n: 'Kat-koe', d: '8–10 rustige herhalingen', how: 'Op handen en knieën. Rond je rug zachtjes, daarna zakt je buik zacht naar de grond. Alleen in het bereik dat prettig voelt.' },
        { n: 'Kindhouding', d: '30–45 sec', how: 'Zit op je hielen, strek je armen voor je uit en laat je borst richting de grond zakken. Adem rustig door je rug heen.' }
      ]
    }
  ];

  var NOTE = 'Pijn die uitstraalt, tintelingen, of klachten die erger worden: sla die oefening over en laat het door je fysio beoordelen. Dit zijn algemene oefeningen, geen vervanging van je eigen fysio-programma.';

  root.LCKracht = { ROUTINES: ROUTINES, NOTE: NOTE };
})(typeof window !== 'undefined' ? window : this);
