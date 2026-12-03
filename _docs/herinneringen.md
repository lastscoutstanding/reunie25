# Herinneringen: Verhalen en Foto's samen

Bouwplan, 3 december 2026. Voorstel en mockups besproken met Bas in Claude Code. Stappen 1 tot en met 7 gebouwd en getest in de testversie (3 december 2026). Stap 8: schema gedraaid, gepusht en live; werkt volgens Bas (3 december 2026). De opruimstap voor het schema staat nog open.

## Wat het wordt

- Het Kampvuur heeft drie tegels: **Herinneringen**, Kletsen en Speurtocht (nu vier: Verhalen, Foto's, Kletsen, Speurtocht).
- Een herinnering heeft een titel (mag leeg), tekst (mag leeg), 0 tot 10 foto's, speltak, jaar en "mijn naam erbij". Er moet tekst of minstens één foto in staan.
- In de stroom: kaart met naam, speltak · jaar, titel, **collage** en de tekst (lang = "Lees verder"). Collage: 1 foto over de hele breedte, 2 naast elkaar, 3 = één groot + twee klein, 4 = raster, 5 of meer = raster met "+N" op de laatste.
- Tik op een foto: grote weergave met pijltjes door de foto's van die herinnering, "2 / 5", onderschrift per foto, de Speurtocht-regel ("Op deze foto: …") en **"Sta je hier liever niet op? Meld het"** voor alleen die foto. Reacties en hartje staan ernaast (vanaf 900 px) of eronder, en horen bij de hele herinnering.
- Twee weergaven: **Stroom** (standaard) en **Alle foto's** (het raster van nu, om snel te bladeren; een tik opent de grote weergave van die herinnering op die foto). Filters speltak, jaar en zoeken blijven.
- "Meld het" onder de tekst = de hele herinnering weg (zoals nu bij een verhaal). "Meld het" bij een foto = alleen die foto weg; de rest blijft staan.

## Keuzes (voorstel; Bas beslist)

1. **Naam**: "Herinneringen" (de site is alleen Nederlands).
2. **Hartjes en reacties per herinnering.** Bestaande hartjes en reacties bij losse foto's gaan mee naar hun herinnering (dubbele hartjes van dezelfde persoon tellen één keer).
3. **Maximaal 10 foto's per herinnering**; het maximum van 30 foto's per persoon blijft.
4. **Beoordeling per herinnering**: het comité plaatst de hele herinnering in één keer, en kan één foto afwijzen (met toelichting) zonder de rest af te wijzen.
5. **Later een foto toevoegen**: alleen die nieuwe foto wacht op het comité; de herinnering blijft zichtbaar.
6. **Tekst aanpassen** van een geplaatste herinnering: zoals nu bij verhalen gaat de herinnering opnieuw langs het comité en is ze tot dan niet zichtbaar. Alternatief: de oude versie blijft zichtbaar tot de nieuwe is goedgekeurd (meer werk: een tweede versie bewaren). Voorstel: zoals nu.
7. **Volgorde van de foto's**: de volgorde bij het delen; in het formulier kan de schrijver een foto naar voren halen ("Maak dit de eerste"). De eerste foto is de grote in de collage.
8. **Zonder titel** begint de kaart gewoon met de collage of de tekst (geen verzonnen titel).

## Onder de motorkap

- De tabel `verhalen` wordt de herinnering (zelfde id's, dus `#verhaal-<id>` blijft werken). `titel` en `tekst` mogen leeg; "tekst of een foto" bewaakt de site en een controle in de functie die plaatst.
- `fotos` krijgt `verhaal` (verwijzing naar de herinnering, `on delete cascade`) en `volgorde`. `fotos.titel` wordt het onderschrift. Elke foto blijft een eigen rij met eigen `status`, `melding` en `toelichting`.
- Zichtbaar voor deelnemers: foto `geplaatst` **en** herinnering `geplaatst`. `foto_zichtbaar()` krijgt die extra voorwaarde (opslagregels).
- **Veilig overgaan**: het schema is eerst alleen toevoegend, zodat de huidige site blijft werken tussen het draaien van het schema en de push. Een trigger op `fotos` maakt bij een foto zonder `verhaal` vanzelf een herinnering aan (foto's met dezelfde `groep` komen in dezelfde). De omzetting van bestaande inhoud is herhaalbaar.
- Omzetting bestaande inhoud: elk verhaal = herinnering met alleen tekst; foto's van één `groep` = één herinnering (speltak/jaar/naam van de foto's, titel leeg, titels worden onderschriften); hartjes en reacties met `foto` gaan naar `verhaal` van die foto.
- `#foto-<id>` (oude links, home, Kletsen) opent de herinnering van die foto in de grote weergave op die foto.

### Ruimte laten voor censureren (nog niet besloten, niet in dit plan)

- Elke foto blijft een eigen rij met eigen status: een gezicht verbergen of een foto melden raakt nooit de hele herinnering.
- Alle weergaven (collage, grote weergave, Alle foto's, Kletsen, home) kiezen het bestand via één hulpfunctie, zodat er later een `beeld` per foto bij kan, zoals bij de dossiers (origineel blijft, deelnemers zien de nieuwste versie, miniatuur gaat mee).
- Een aanpassing door het comité stuurt de herinnering niet opnieuw langs het comité en laat hartjes en reacties staan (`reunie.comite = '1'`).

## Stappen

Elke stap is een eigen commit en wordt getest in de testversie (DEMO). Niets gaat live tot stap 8.

1. **Schema** (`_supabase/schema.sql`, toevoegend): kolommen `fotos.verhaal`, `fotos.volgorde`; `verhalen.titel`/`tekst` mogen leeg; trigger die een herinnering aanmaakt; omzetting bestaande inhoud; `herinneringen_lijst()` (herinneringen met hun foto's), aangepaste `foto_zichtbaar()`, `fotos_stempel` (max. 10 per herinnering), `hartjes()`/`zet_hartje()` en `plaats_reactie()` (foto → zijn herinnering), `fotos_van()`, tellers (`aantal_verhalen`, `aantal_fotos`, `aantal_te_beoordelen`, `nieuw_voor_mij`). Oude functies blijven tot stap 8 bestaan.
2. **Datalaag** (`data.js`, DEMO en live): `herinneringen()`, `deelHerinnering()` (eerst de rij, dan de foto's, zoals nu), `bewaarHerinnering()`, foto toevoegen/weghalen/volgorde, melden per foto of tekst. Testgegevens: de drie voorbeeldverhalen en de voorbeeldfoto's omgezet, plus een herinnering met vijf foto's.
3. **Kampvuur → Herinneringen** (`kampvuur.html`, `theme.css`): drie tegels, stroom met collage, Alle foto's, grote weergave per herinnering, formulier delen/aanpassen (foto's toevoegen, onderschrift, volgorde, Speurtocht-vinkje per foto), hartje, reacties, melden. Oude adressen (`#verhalen`, `#fotos`, `#verhaal-…`, `#foto-…`) werken door.
4. **Rest van de site**: Kletsen (kaartjes "reageerden op een herinnering"), home "Nieuw bij het kampvuur" en teaser-aantallen, Mijn inschrijving (hartjes, "niet geplaatst"), `herinneringen.html` (stuurt al door).
5. **Beheer → Te beoordelen**: één blok per herinnering (tekst + foto's): plaatsen, afwijzen, aanpassen, één foto afwijzen; gemelde herinneringen en gemelde foto's; bolletjes.
6. **Speurtocht en Overleg**: groepsfoto voorstellen per foto in het formulier en in de grote weergave; dossier van een foto; album-foto van het comité wordt een herinnering "gedeeld door het comité"; Overleg-knopjes bij herinneringen (soort `verhaal`) en bij een foto.
7. **Teksten en documentatie**: privacyverklaring, `vragen.txt`, `.claude/CLAUDE.md`, `_docs/beheer.md`; uitschrijven en verwijderen door het comité nalopen (foto's en bestanden gaan mee).
8. **Live**: Bas draait het schema in de SQL Editor, controleert met een paar `select`s dat de omzetting klopt, daarna direct de push. Live testen (lijst hieronder). Daarna een kleine opruimstap voor het schema (oude functies weg).

## Live testen na stap 8

- Herinnering met alleen tekst, met alleen foto's, met beide; collage bij 1 t/m 6 foto's (ook op iPhone).
- Grote weergave: pijltjes, vegen, onderschrift, melden van één foto, reacties en hartje.
- Aanpassen: tekst (gaat opnieuw langs het comité), foto toevoegen (alleen die wacht), foto weghalen, volgorde.
- Beheer: plaatsen, één foto afwijzen, gemelde foto weer tonen, bolletjes.
- Oude links `#verhaal-…` en `#foto-…`, Kletsen-kaartjes, home.
- Speurtocht: groepsfoto voorstellen, dossier maken, album-vinkje.
- Uitschrijven met herinneringen: rijen en bestanden weg.
