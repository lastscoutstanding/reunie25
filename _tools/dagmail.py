#!/usr/bin/env python3
"""Daily update by mail for the comité (run by .github/workflows/dagmail.yml).

Asks Supabase (dagmail) what is new for every comité member who switched the update on at
Beheer > Comité, mails those with something new through Resend, and tells Supabase who is done
(dagmail_verstuurd). What is still open only comes along in a mail; it never makes one by itself.

Environment:
  DAGMAIL_SLEUTEL   secret key; its SHA-256 hash is in the table dagmail_sleutel
  RESEND_API_KEY    Resend API key with sending access
  SCHEDULE          the cron line that started the run (github.event.schedule); empty = run now
  DRY_RUN=1         build the mails and print only their subjects; send nothing, change nothing

The run log of a public repository is public: it never prints names or addresses.

Test without network:  python3 -I _tools/dagmail.py --test voorbeeld.json uitmap/
(voorbeeld.json = what dagmail() returns; writes one .html and .txt per mail.)
"""
import datetime as dt
import html
import json
import os
import sys
import time
import urllib.error
import urllib.request
from zoneinfo import ZoneInfo

SUPABASE_URL = 'https://glvrsppggmfksimpfckp.supabase.co'
# Publishable ("anon") key: public by design (also in data.js).
SUPABASE_KEY = 'sb_publishable_drDndhRXZy_Hql9f9G5ROA_I5FW7pML'
SITE = 'https://reunie.scoutingbrandevoort.nl/'
AFZENDER = 'Reünie Scouting Brandevoort <noreply@lastscoutstanding.com>'
NL = ZoneInfo('Europe/Amsterdam')
UUR = 6  # Dutch time
UA = 'reunie25-dagmail/1.0'

DAGEN = ['maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag', 'zondag']
MAANDEN = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus',
           'september', 'oktober', 'november', 'december']
ERBIJ = {'ja': 'ja', 'misschien': 'misschien', 'nee': 'helaas niet'}


# ---------------------------------------------------------------- helpers

def n(aantal, enkel, meer):
    return f'{aantal} {enkel if aantal == 1 else meer}'


def en(lijst):
    return ' en '.join([', '.join(lijst[:-1]), lijst[-1]]) if len(lijst) > 1 else ''.join(lijst)


def namen(lijst, max_=8):
    if len(lijst) <= max_:
        return en(lijst)
    rest = len(lijst) - max_
    return ', '.join(lijst[:max_]) + f' en {n(rest, "ander", "anderen")}'


def som(d):
    return sum((d or {}).values())


def sinds_tekst(sinds, nu):
    t = dt.datetime.fromisoformat(sinds).astimezone(NL)
    vandaag = nu.astimezone(NL).date()
    klok = f'{t.hour}:{t.minute:02d}'
    if t.date() == vandaag - dt.timedelta(days=1):
        return f'gisteren {klok}'
    if t.date() == vandaag:
        return f'vandaag {klok}'
    return f'{DAGEN[t.weekday()]} {t.day} {MAANDEN[t.month - 1]} {klok}'


def is_nieuw(p):
    return bool(p['inschrijvingen'] or p['erbij'] or p['uitgeschreven'] or p['overleg']
                or som(p['beoordelen_nieuw']) or som(p.get('speur_nieuw')) or p.get('reactiefotos'))


def beoordelen_tekst(b):
    delen = []
    if b.get('herinneringen'):
        delen.append(n(b['herinneringen'], 'herinnering', 'herinneringen'))
    if b.get('fotos'):
        delen.append(n(b['fotos'], "foto bij een geplaatste herinnering", "foto's bij geplaatste herinneringen"))
    if b.get('profielfotos'):
        delen.append(n(b['profielfotos'], 'gemelde profielfoto', "gemelde profielfoto's"))
    if b.get('berichten'):
        delen.append(n(b['berichten'], 'gemeld bericht bij Kletsen', 'gemelde berichten bij Kletsen'))
    return ' · '.join(delen)


def speur_tekst(sp):
    delen = []
    if sp.get('meldingen'):
        delen.append(n(sp['meldingen'], 'melding', 'meldingen'))
    if sp.get('voorstellen'):
        delen.append(n(sp['voorstellen'], 'naamvoorstel', 'naamvoorstellen'))
    if sp.get('fotos'):
        delen.append(n(sp['fotos'], 'voorgestelde groepsfoto', "voorgestelde groepsfoto's"))
    return ' · '.join(delen)


# ---------------------------------------------------------------- the mail

def maak_mail(p, nu):
    """Returns (subject, html, text) for one member."""
    nieuw, open_ = [], []   # items: (title, [lines], (link text, url) or None)

    ins = p['inschrijvingen']
    if ins:
        regels = []
        for i in ins:
            extra = []
            if i.get('takken'):
                extra.append(i['takken'])
            if i.get('erbij') and i['erbij'] != 'ja':
                extra.append(ERBIJ.get(i['erbij'], i['erbij']))
            if i.get('geparkeerd'):
                extra.append('geparkeerd')
            regel = i['naam'] + (f' ({", ".join(extra)})' if extra else '')
            if i.get('op_lijst'):
                regel += ': adres staat al op de lijst, zie Om te beslissen'
            regels.append(regel)
        nieuw.append((n(len(ins), 'nieuwe inschrijving', 'nieuwe inschrijvingen'), regels,
                      ('Bekijk ze op Beheer', SITE + 'beheer.html')))
    if p['erbij']:
        regels = [f'{e["naam"]}: nu {ERBIJ.get(e["erbij"], e["erbij"])}'
                  + (' (al betaald)' if e['erbij'] != 'ja' and e.get('betaald') else '') for e in p['erbij']]
        nieuw.append(('“Ben je erbij?” gewijzigd', regels, None))
    if p['uitgeschreven']:
        nieuw.append((n(len(p['uitgeschreven']), 'uitgeschreven', 'uitgeschreven'),
                      [namen(p['uitgeschreven']) + ' (staat nu op de lijst als “heeft zichzelf uitgeschreven”)'], None))
    ov = p['overleg']
    if ov:
        totaal = sum(g['berichten'] for g in ov)
        regels = []
        for g in ov:
            wie = en(g.get('namen') or [])
            if g['berichten']:
                regel = f'“{g["titel"]}” · {n(g["berichten"], "bericht", "berichten")}' + (f' van {wie}' if wie else '')
            else:
                regel = f'“{g["titel"]}” · nieuw gesprek'
            if g.get('status') == 'hot':
                regel += ' · hot'
            regels.append(regel)
        titel = n(totaal, 'nieuw bericht in Overleg', 'nieuwe berichten in Overleg') if totaal else \
            n(len(ov), 'nieuw gesprek in Overleg', 'nieuwe gesprekken in Overleg')
        link = SITE + (f'beheer.html#overleg-{ov[0]["id"]}' if len(ov) == 1 else 'beheer.html#overleg')
        nieuw.append((titel, regels, ('Open Overleg', link)))
    bn = som(p['beoordelen_nieuw'])
    if bn:
        nieuw.append((n(bn, 'nieuw om te beoordelen', 'nieuw om te beoordelen'), [beoordelen_tekst(p['beoordelen_nieuw'])], None))
    sn = som(p.get('speur_nieuw'))
    if sn:
        nieuw.append((f'Speurtocht: {sn} nieuw om te beslissen', [speur_tekst(p['speur_nieuw'])], None))
    rf = p.get('reactiefotos') or 0
    if rf:
        # Visible at once, without review: the comité takes a look.
        nieuw.append((n(rf, "nieuwe foto in een reactie", "nieuwe foto's in reacties"),
                      ['Meteen zichtbaar bij het Kampvuur, zonder beoordeling vooraf. Even kijken of het goed is?'],
                      ("Naar Alle foto's", SITE + 'kampvuur.html#fotos')))
    kv = p.get('kampvuur') or {}
    kv_delen = []
    if kv.get('herinneringen'):
        kv_delen.append(n(kv['herinneringen'], 'herinnering geplaatst', 'herinneringen geplaatst'))
    if kv.get('berichten'):
        kv_delen.append(n(kv['berichten'], 'bericht bij Kletsen', 'berichten bij Kletsen'))
    if kv_delen:
        nieuw.append(('Kampvuur', [' · '.join(kv_delen)], ('Naar het Kampvuur', SITE + 'kampvuur.html')))

    bo = som(p['beoordelen'])
    if bo:
        open_.append((n(bo, 'te beoordelen', 'te beoordelen'), [beoordelen_tekst(p['beoordelen'])],
                      ('Naar Te beoordelen', SITE + 'beheer.html#beoordelen')))
    if p['beslis']:
        open_.append((n(len(p['beslis']), 'inschrijving om te beslissen', 'inschrijvingen om te beslissen'),
                      [namen(p['beslis']) + ': het adres hoort bij iemand op de lijst'],
                      ('Naar Iedereen', SITE + 'beheer.html#iedereen')))
    so = som(p.get('speur'))
    if so:
        open_.append((f'Speurtocht: {so} om te beslissen', [speur_tekst(p['speur'])],
                      ('Naar de Speurtocht', SITE + 'beheer.html#speurtocht')))
    if p['betalen']:
        open_.append((n(len(p['betalen']), 'persoon', 'mensen') + ' al langer dan een week “ja”, nog niet betaald',
                      [namen(p['betalen'])], ('Naar Iedereen (tegel “Ja, nog niet betaald”)', SITE + 'beheer.html#iedereen')))

    # Subject: the most important numbers.
    delen = []
    if ins:
        delen.append(n(len(ins), 'nieuwe inschrijving', 'nieuwe inschrijvingen'))
    if ov:
        berichten = sum(g['berichten'] for g in ov)
        delen.append(n(berichten, 'bericht in Overleg', 'berichten in Overleg') if berichten
                     else n(len(ov), 'nieuw gesprek in Overleg', 'nieuwe gesprekken in Overleg'))
    if rf:
        delen.append(n(rf, 'foto in een reactie', "foto's in reacties"))
    if bo:
        delen.append(f'{bo} te beoordelen')
    beslis = len(p['beslis']) + so
    if beslis:
        delen.append(f'{beslis} om te beslissen')
    onderwerp = 'Reünie: ' + (' · '.join(delen[:3]) if delen else 'update van de site')

    groet = f'Goedemorgen {p["voornaam"]},' if p.get('voornaam') else 'Goedemorgen,'
    intro = f'Dit gebeurde er sinds {sinds_tekst(p["sinds"], nu)} op de site.'
    voet = ('Je krijgt deze mail omdat je “Dagelijkse update” aanzette op Beheer → Comité. Uitzetten kan daar. '
            'Is er niets nieuws, dan krijg je geen mail.')

    # Plain text
    tekst = [groet, '', intro, '']
    for kop, blok in (('NIEUW', nieuw), ('WACHT NOG OP HET COMITÉ', open_)):
        if not blok:
            continue
        tekst.append(kop)
        for titel, regels, link in blok:
            tekst.append(f'- {titel}')
            tekst += [f'  {r}' for r in regels if r]
            if link:
                tekst.append(f'  {link[1]}')
        tekst.append('')
    tekst += [f'Beheer: {SITE}beheer.html', '', '--', voet]

    # HTML: tables and inline styles, which mail programs understand.
    E = html.escape
    A = 'color:#2c4696'

    def blok_html(kop, blok):
        if not blok:
            return ''
        rijen = []
        for titel, regels, link in blok:
            regels_html = '<br>'.join(E(r) for r in regels if r)
            link_html = f'<br><a href="{E(link[1])}" style="{A}">{E(link[0])} →</a>' if link else ''
            rijen.append(
                '<tr><td style="padding:8px 0;border-bottom:1px solid #eeeeee">'
                f'<b>{E(titel)}</b>'
                + (f'<br><span style="color:#555555;font-size:14px">{regels_html}</span>' if regels_html else '')
                + link_html + '</td></tr>')
        return (f'<p style="margin:20px 0 4px;font-size:13px;font-weight:bold;letter-spacing:.05em;color:#2c4696">'
                f'<span style="border-bottom:2px solid #ffe400">{E(kop)}</span></p>'
                '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">'
                + ''.join(rijen) + '</table>')

    inhoud = (
        '<!DOCTYPE html><html lang="nl"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1">'
        f'<title>{E(onderwerp)}</title></head>'
        '<body style="margin:0;padding:0;background:#f3f4f7">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f7"><tr><td align="center" style="padding:16px 8px">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:10px;'
        'font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#222222">'
        '<tr><td style="background:#2c4696;color:#ffffff;padding:14px 20px;border-radius:10px 10px 0 0">'
        '<span style="color:#ffe400;font-size:12px;font-weight:bold;letter-spacing:.04em">25 JAAR SCOUTING BRANDEVOORT</span><br>'
        '<span style="font-size:18px;font-weight:bold">Update van de reünie-site</span></td></tr>'
        '<tr><td style="padding:18px 20px 8px">'
        f'<p style="margin:0 0 10px">{E(groet)}</p><p style="margin:0">{E(intro)}</p>'
        + blok_html('NIEUW', nieuw) + blok_html('WACHT NOG OP HET COMITÉ', open_)
        + f'<p style="margin:18px 0 8px"><a href="{SITE}beheer.html" style="display:inline-block;background:#2c4696;color:#ffffff;'
        'text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:bold">Open Beheer</a></p>'
        '</td></tr>'
        f'<tr><td style="background:#f6f7fa;color:#777777;font-size:13px;padding:12px 20px;border-radius:0 0 10px 10px">{E(voet)}</td></tr>'
        '</table></td></tr></table></body></html>')
    return onderwerp, inhoud, '\n'.join(tekst)


def maak_antwoord_mail(a):
    """Brievenbus: the comité answered a participant, who has not read it on the site yet.
    Returns (subject, html, text)."""
    E = html.escape
    onderwerp = 'Antwoord van het reüniecomité'
    groet = f'Hoi {a["voornaam"]},' if a.get('voornaam') else 'Hoi,'
    link = SITE + 'mijn.html#brieven'
    berichten = a.get('berichten') or []
    tekst = [groet, '', 'Het reüniecomité heeft je bericht beantwoord:' if len(berichten) == 1
             else 'Het reüniecomité heeft je bericht beantwoord, in een paar berichten:', '']
    for b in berichten:
        tekst += [f'  {r}' for r in b['tekst'].splitlines()] + ([f'  – {b["wie"]}'] if b.get('wie') else []) + ['']
    tekst += [f'Reageren kan op Mijn inschrijving: {link}', '', '--',
              'Je krijgt deze mail omdat je het comité een bericht stuurde via de reünie-site. '
              'Lees je het antwoord eerder op de site, dan krijg je geen mail.']
    blokken = ''.join(
        '<div style="border-left:3px solid #ffe400;background:#fffbe0;padding:8px 12px;margin:0 0 10px;border-radius:6px">'
        + E(b['tekst']).replace('\n', '<br>')
        + (f'<br><span style="color:#777777;font-size:13px">– {E(b["wie"])}</span>' if b.get('wie') else '') + '</div>'
        for b in berichten)
    inhoud = (
        '<!DOCTYPE html><html lang="nl"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1">'
        f'<title>{E(onderwerp)}</title></head>'
        '<body style="margin:0;padding:0;background:#f3f4f7">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f7"><tr><td align="center" style="padding:16px 8px">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:10px;'
        'font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#222222">'
        '<tr><td style="background:#2c4696;color:#ffffff;padding:14px 20px;border-radius:10px 10px 0 0">'
        '<span style="color:#ffe400;font-size:12px;font-weight:bold;letter-spacing:.04em">25 JAAR SCOUTING BRANDEVOORT</span><br>'
        '<span style="font-size:18px;font-weight:bold">Antwoord van het reüniecomité</span></td></tr>'
        '<tr><td style="padding:18px 20px 8px">'
        f'<p style="margin:0 0 10px">{E(groet)}</p><p style="margin:0 0 12px">{E(tekst[2])}</p>' + blokken
        + f'<p style="margin:18px 0 8px"><a href="{link}" style="display:inline-block;background:#2c4696;color:#ffffff;'
        'text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:bold">Reageren op Mijn inschrijving</a></p>'
        '</td></tr>'
        f'<tr><td style="background:#f6f7fa;color:#777777;font-size:13px;padding:12px 20px;border-radius:0 0 10px 10px">{E(tekst[-1])}</td></tr>'
        '</table></td></tr></table></body></html>')
    return onderwerp, inhoud, '\n'.join(tekst)


# ---------------------------------------------------------------- network

def verzoek(url, body, headers):
    req = urllib.request.Request(url, data=json.dumps(body).encode(), method='POST',
                                 headers={'Content-Type': 'application/json', 'User-Agent': UA, **headers})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            tekst = r.read().decode()
            return json.loads(tekst) if tekst else None
    except urllib.error.HTTPError as e:
        # Only the status and the error name: the body could contain an address, and the log is public.
        try:
            fout = json.loads(e.read().decode())
            naam = fout.get('name') or fout.get('code') or ''
        except Exception:
            naam = ''
        raise RuntimeError(f'{url.split("?")[0]}: HTTP {e.code} {naam or ""}'.strip()) from None


def rpc(naam, body):
    return verzoek(f'{SUPABASE_URL}/rest/v1/rpc/{naam}', body,
                   {'apikey': SUPABASE_KEY, 'Authorization': f'Bearer {SUPABASE_KEY}'})


def stuur(aan, onderwerp, inhoud, tekst, sleutel):
    return verzoek('https://api.resend.com/emails',
                   {'from': AFZENDER, 'to': [aan], 'subject': onderwerp, 'html': inhoud, 'text': tekst},
                   {'Authorization': f'Bearer {sleutel}'})


def juiste_uur(schedule, nu):
    """Two cron lines (4:00 and 5:00 UTC); only the one that is 6:00 in the Netherlands sends."""
    if not schedule:
        return True
    uur_utc = int(schedule.split()[1])
    verschil = int(nu.astimezone(NL).utcoffset().total_seconds() // 3600)
    return uur_utc == UUR - verschil


def main():
    if len(sys.argv) == 4 and sys.argv[1] == '--test':
        data = json.load(open(sys.argv[2], encoding='utf-8'))
        nu = dt.datetime.fromisoformat(data['nu'])
        os.makedirs(sys.argv[3], exist_ok=True)
        for p in data['aan']:
            if not is_nieuw(p):
                print(f'{p["email"]}: niets nieuws, geen mail')
                continue
            onderwerp, inhoud, tekst = maak_mail(p, nu)
            basis = os.path.join(sys.argv[3], p['email'].split('@')[0])
            open(basis + '.html', 'w', encoding='utf-8').write(inhoud)
            open(basis + '.txt', 'w', encoding='utf-8').write(f'Onderwerp: {onderwerp}\n\n{tekst}\n')
            print(f'{p["email"]}: {onderwerp}')
        for a in data.get('antwoorden', []):
            onderwerp, inhoud, tekst = maak_antwoord_mail(a)
            basis = os.path.join(sys.argv[3], 'antwoord-' + a['email'].split('@')[0])
            open(basis + '.html', 'w', encoding='utf-8').write(inhoud)
            open(basis + '.txt', 'w', encoding='utf-8').write(f'Onderwerp: {onderwerp}\n\n{tekst}\n')
            print(f'{a["email"]}: {onderwerp} ({len(a["ids"])})')
        return 0

    nu = dt.datetime.now(dt.timezone.utc)
    if not juiste_uur(os.environ.get('SCHEDULE', ''), nu):
        print('Niet het run-moment van 6:00 Nederlandse tijd; niets te doen.')
        return 0
    sleutel = os.environ.get('DAGMAIL_SLEUTEL', '')
    resend = os.environ.get('RESEND_API_KEY', '')
    proef = os.environ.get('DRY_RUN') == '1'
    if not sleutel or (not resend and not proef):
        print('DAGMAIL_SLEUTEL of RESEND_API_KEY ontbreekt (GitHub secrets).')
        return 1

    data = rpc('dagmail', {'sleutel': sleutel})
    klaar, fouten = [], 0
    for p in data['aan']:
        if not is_nieuw(p):
            print('niets nieuws, geen mail')
            klaar.append(p['email'])
            continue
        onderwerp, inhoud, tekst = maak_mail(p, nu)
        if proef:
            print(f'proef: {onderwerp}')
            continue
        try:
            stuur(p['email'], onderwerp, inhoud, tekst, resend)
            print(f'verstuurd: {onderwerp}')
            klaar.append(p['email'])
        except Exception as e:  # keep going for the others
            print(f'mislukt: {e}')
            fouten += 1
        time.sleep(0.6)  # Resend allows 2 requests per second
    if klaar and not proef:
        rpc('dagmail_verstuurd', {'sleutel': sleutel, 'adressen': klaar, 'tot': data['nu']})

    # Brievenbus: answers of the comité that the participant has not read on the site yet.
    gemaild, n_antw = [], 0
    for a in data.get('antwoorden', []):
        onderwerp, inhoud, tekst = maak_antwoord_mail(a)
        if proef:
            print('proef: antwoord van het comité')
            continue
        try:
            stuur(a['email'], onderwerp, inhoud, tekst, resend)
            gemaild += a['ids']
            n_antw += 1
        except Exception as e:
            print(f'antwoord mislukt: {e}')
            fouten += 1
        time.sleep(0.6)
    if gemaild:
        rpc('dagmail_antwoorden_gemaild', {'sleutel': sleutel, 'ids': gemaild})
    print(f'{len(data["aan"])} met de update aan, {n_antw} antwoord(en) gemaild, {fouten} mislukt.')
    return 1 if fouten else 0


if __name__ == '__main__':
    sys.exit(main())
