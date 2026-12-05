# Iedereen: één lijst van wie we willen bereiken

Plan, besproken op 4 december 2026. Nog niet gebouwd; eerst een mockup, na akkoord van Bas.

## Aanleiding

Er zijn drie losse lijsten: inschrijvingen (`deelnemers`), gevonden personen uit de Speurtocht (`gezochten`) en een maillijst van 248 mensen die buiten de site om zijn uitgenodigd. Het comité wil per persoon zien hoe ver we zijn, en op die basis groepen aanschrijven (betaalherinnering, herinnering om in te schrijven, "je staat op een foto").

## Besloten

- **Geen samenvoeging van tabellen**, maar één laag erbovenop. Inschrijvingen blijven van de deelnemer zelf (eigen regels, publieke velden, `speur_sleutels`).
- **De maillijst gaat in `gezochten`** (namen), adressen in `gezocht_contact` (alleen comité). Bij inschrijven met een adres van de lijst: automatisch koppelen; anders via de bestaande "lijkt op"-check in Beslissen.
- **Contactmomenten als logboek** (persoon, datum, soort: uitnodiging gemaild, herinnering, link doorgestuurd, bounce), niet als één status.
- **Bounces bijhouden.** Een bounce zet de persoon voor deelnemers weer op "gezocht", zodat ze kunnen helpen.
- **Statussen zoveel mogelijk afgeleid**: aangemeld, erbij, betaald, geparkeerd, aantal foto's. Alleen contactmomenten worden met de hand gezet.
- **Beheer → "Iedereen"**: één regel per persoon, tegels als filter, "Kopieer e-mailadressen" (BCC) en "Markeer als gemaild" voor de selectie. De site verstuurt zelf geen mails (Resend-limiet is nodig voor inlogcodes).
- **Spelbeheerders**: zien alle namen van de lijst (ook aangeschreven mensen), zonder adressen en notities; kunnen een cirkel aan iemand van de lijst koppelen en nieuwe personen toevoegen (zoals nu). Ze zien wel dát het comité contact heeft.
- **Deelnemers**: zien iemand van de lijst pas als die op een foto gekoppeld is. Een getypte naam die op de lijst staat, wordt achter de schermen aan die persoon gekoppeld (de "Bedoel je misschien…?"-check moet daarvoor ook tegen onzichtbare namen vergelijken, zonder ze te tonen). Gemaild = voor deelnemers "het comité heeft contact", dus geen "Ik stuur de link door".
- **Privacy**: de maillijst op de site is een nieuwe verwerking. Opnemen in de privacyverklaring en in het wissen uiterlijk 23 augustus 2027.

## Het mailbestand (5 december 2026)

- Excel, 261 regels (niet 248). Kolommen: E-mailadres, Voornaam, Achternaam (met tussenvoegsel), Geboortedatum, Aanmelddatum, Speltak, Functie.
- Besluit Bas: alleen voornaam, achternaam, e-mail en geboortejaar (uit de geboortedatum) overnemen. Speltak en functie vult iemand zelf in bij inschrijven.
- Let op bij importeren en koppelen:
  - Bij jonge leden is het adres vaak van een ouder. Eén adres kan bij meer kinderen horen, en één kind kan op meer regels staan met verschillende adressen.
  - Soms staan twee mensen op één regel ("X en Y"): splitsen in twee personen met hetzelfde adres.
  - Daarom alleen automatisch koppelen als adres én naam kloppen; alleen het adres = voorstel in Beslissen.
  - Twee groepen aanmelddatums (23-12-2025 met speltak/functie, 30-11-2026 zonder): betekenis navragen.
- Het bestand komt niet in de repo; de import-SQL ook niet.

## Open

- Wat de aanmelddatum betekent.
- Of spelbeheerders de datum van een contactmoment mogen zien.

## Stappen (voorlopig)

1. Mockup: Beheer → Iedereen (comité) en de weergave voor spelbeheerders.
2. Schema: logboek contactmomenten, import, koppelen bij inschrijven, aangepaste Speurtocht-functies.
3. Beheer → Iedereen met filters en kopiëren.
4. Privacyverklaring bijwerken.
