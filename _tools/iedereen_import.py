"""Build the one-time import SQL for Beheer > Iedereen from the mailing-list export (xlsx).

Usage: python3 -I _tools/iedereen_import.py <export.xlsx> <out.sql>
Sheet 1 = addresses that were mailed; sheet 3 ("Opgeschoond") = bounces.
Only first name, last name, address and birth year are used (decision Bas, 5 Dec 2026).
"""
import json, re, sys, unicodedata, zipfile
import xml.etree.ElementTree as ET
from datetime import date, timedelta

NS = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
GEMAILD = '2026-11-30'


def col(ref):
    n = 0
    for c in re.match(r'[A-Z]+', ref).group():
        n = n * 26 + ord(c) - 64
    return n - 1


def bladen(pad):
    z = zipfile.ZipFile(pad)
    shared = [''.join(t.text or '' for t in si.iter('{%s}t' % NS['m']))
              for si in ET.fromstring(z.read('xl/sharedStrings.xml')).findall('m:si', NS)]
    def blad(n):
        rows = []
        for r in ET.fromstring(z.read(f'xl/worksheets/sheet{n}.xml')).iter('{%s}row' % NS['m']):
            v = {}
            for c in r.findall('m:c', NS):
                x = c.find('m:v', NS)
                v[col(c.get('r'))] = shared[int(x.text)] if c.get('t') == 's' and x is not None else (x.text if x is not None else '')
            if v:
                rows.append([v.get(i, '').strip() for i in range(max(v) + 1)])
        kop = rows[0]
        return [dict(zip(kop, r + [''] * (len(kop) - len(r)))) for r in rows[1:]]
    return blad(1), blad(3)


def dag(serieel):
    return (date(1899, 12, 30) + timedelta(days=int(float(serieel)))) if serieel else None


def sleutel(voor, achter):
    s = unicodedata.normalize('NFKD', f'{voor} {achter}').encode('ascii', 'ignore').decode().lower()
    return ' '.join(s.split())


def splits(voor, achter):
    """'Niels en Evi' 'van Moll' -> two people; 'Timo en Polina' 'Marcuks en Marcuka' -> pairs."""
    vn = [v.strip() for v in re.split(r'\s+en\s+', voor) if v.strip()]
    an = [a.strip() for a in re.split(r'\s+en\s+', achter)] if len(vn) > 1 else [achter]
    if len(an) != len(vn):
        an = [achter] * len(vn)
    return list(zip(vn, an))


def main(pad, uit):
    blad1, bounces = bladen(pad)
    personen, overgeslagen = {}, []

    def persoon(voor, achter, jaar):
        k = sleutel(voor, achter)
        p = personen.setdefault(k, {'voornaam': voor, 'achternaam': achter, 'geboortejaar': None, 'adressen': {}})
        if jaar and not p['geboortejaar']:
            p['geboortejaar'] = jaar
        return p

    def jaar_van(r):
        d = dag(r.get('Geboortedatum'))
        return d.year if d and 1900 <= d.year <= 2030 else None

    # Guardians' addresses on the bounce sheet belong to that child (sheet 1 has them without a name).
    voogd = {}
    for r in bounces:
        for v in (r.get('Voogd 1 naam'), r.get('Voogd 2 naam')):
            if v and '@' in v:
                voogd[v.lower()] = (r['Voornaam'], r['Achternaam'], jaar_van(r))

    for r in blad1:
        adres, voor, achter = r['E-mailadres'].lower(), r['Voornaam'], r['Achternaam']
        if not voor and adres in voogd:
            voor, achter, j = voogd[adres]
            r = {**r, 'Geboortedatum': ''}
        if not voor:
            overgeslagen.append(('geen naam', adres)); continue
        if voor.lower() == 'stichting':
            overgeslagen.append(('organisatie', f'{voor} {achter}')); continue
        for v, a in splits(voor, achter):
            persoon(v, a, jaar_van(r))['adressen'].setdefault(adres, None)

    for r in bounces:
        adres, op = r['E-mailadres'].lower(), dag(r.get('Opschoondatum'))
        for v, a in splits(r['Voornaam'], r['Achternaam']):
            persoon(v, a, jaar_van(r))['adressen'][adres] = op.isoformat() if op else GEMAILD

    lijst = [{'voornaam': p['voornaam'][:60], 'achternaam': p['achternaam'][:80], 'geboortejaar': p['geboortejaar'],
              'adressen': [{'adres': a, 'terug_op': t} for a, t in sorted(p['adressen'].items())]}
             for p in sorted(personen.values(), key=lambda p: sleutel(p['voornaam'], p['achternaam']))]
    data = '[\n' + ',\n'.join(json.dumps(p, ensure_ascii=False) for p in lijst) + '\n]'
    assert '$json$' not in data

    sql = f"""-- Import mailbestand voor Beheer > Iedereen ({len(lijst)} personen). Eenmalig, ná het schema.
-- Bevat e-mailadressen: niet in de repo zetten, na gebruik weggooien.
-- Mag twee keer draaien: bestaande personen en logregels worden niet dubbel gemaakt.
--   Ingeschreven (zelfde adres en naam, of zelfde naam): alleen "Uitnodiging {GEMAILD}" in het logboek.
--   Al in de Speurtocht met dezelfde naam: adressen en geboortejaar erbij.
--   Anders: nieuwe persoon (bron 'mail').
do $do$
declare
  r jsonb; g uuid; d uuid;
  n_deelnemer int := 0; n_speur int := 0; n_nieuw int := 0;
begin
  for r in select * from jsonb_array_elements($json${data}$json$::jsonb) loop
    d := null; g := null;
    select x.id into d from deelnemers x
      where lower(trim(x.voornaam)) = lower(r ->> 'voornaam') and lower(trim(x.achternaam)) = lower(r ->> 'achternaam')
      order by (adres_norm(x.email) in (select adres_norm(e ->> 'adres') from jsonb_array_elements(r -> 'adressen') e)) desc
      limit 1;
    if d is not null then
      insert into contactmomenten (deelnemer, soort, op, door) values (d, 'uitnodiging', '{GEMAILD}', 'mailbestand') on conflict do nothing;
      n_deelnemer := n_deelnemer + 1;
      continue;
    end if;
    select p.id into g from gezochten p
      where lower(trim(p.voornaam)) = lower(r ->> 'voornaam') and lower(trim(p.achternaam)) = lower(r ->> 'achternaam') limit 1;
    if g is null then
      insert into gezochten (voornaam, achternaam, geboortejaar, bron)
        values (r ->> 'voornaam', r ->> 'achternaam', (r ->> 'geboortejaar')::int, 'mail') returning id into g;
      n_nieuw := n_nieuw + 1;
    else
      update gezochten p set geboortejaar = coalesce(p.geboortejaar, (r ->> 'geboortejaar')::int) where p.id = g;
      n_speur := n_speur + 1;
    end if;
    insert into gezocht_adressen (gezocht, adres, terug_op)
      select g, e ->> 'adres', (e ->> 'terug_op')::date from jsonb_array_elements(r -> 'adressen') e
      on conflict (gezocht, adres) do update set terug_op = coalesce(gezocht_adressen.terug_op, excluded.terug_op);
    insert into contactmomenten (gezocht, soort, op, door) values (g, 'uitnodiging', '{GEMAILD}', 'mailbestand') on conflict do nothing;
    perform iedereen_status(g);
  end loop;
  raise notice 'ingeschreven: %, al in de Speurtocht: %, nieuw: %', n_deelnemer, n_speur, n_nieuw;
end
$do$;
"""
    open(uit, 'w').write(sql)
    print('persons:', len(lijst), '| addresses:', sum(len(p['adressen']) for p in lijst),
          '| bounced:', sum(1 for p in lijst for a in p['adressen'] if a['terug_op']),
          '| with birth year:', sum(1 for p in lijst if p['geboortejaar']))
    print('skipped:', overgeslagen)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
