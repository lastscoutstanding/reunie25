// One card for a person we want to reach, the same in Beheer > Iedereen (comité) and Beheer >
// Speurtocht > Personen (spelbeheerders): status, link passed on, name and birth year, faces, and
// for the comité contact details and the contact log; then merge, link and remove.
// Persoonkaart.html(p, ctx) draws it, Persoonkaart.koppel(container, opties) handles its buttons.
//   p:   a person from Data.speurBeheer() (id 'p:<id>')
//   ctx: { comite, fotos (html of the faces), log ([moment]), gebeurt ([event] from iedereen(), the
//          automatic log; added to the list and bounces are taken from p itself), notitie (registration),
//          anderen ([[id, naam]]),
//          regs ([[registration id, naam]]), nFotos }
//   opties: { klaar: async () => reload, open: id => keep that card open, sluit: id => close it }
// Persoonkaart.inschrijving(r, ctx) is the card for someone who signed up (comité, Iedereen).
const Persoonkaart = (() => {
  const E = Reunie.esc;
  const STATUS = { gezocht: 'Gezocht', comite: 'Comité heeft contact', onbereikbaar: 'Niet te bereiken', nee: 'Wil niet meedoen' };
  const SOORT = { uitnodiging: 'Uitnodiging', herinnering: 'Herinnering om in te schrijven', betaal: 'Betaalherinnering',
                  foto: 'Je staat op een foto', link: 'Link doorgestuurd', anders: 'Anders' };
  const LINK_DAGEN = 14;
  const vandaag = () => new Date().toLocaleDateString('sv');
  const datum = d => d ? new Date(String(d).slice(0, 10) + 'T12:00').toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const datumKort = d => d ? new Date(String(d).slice(0, 10) + 'T12:00').toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }) : '';
  const kaarten = new Map();   // id -> { p, ctx } of the cards drawn last

  // A link counts while someone is passing it on and the comité has no contact yet.
  const linkOnderweg = p => !!p.link_naam && !['comite', 'nee'].includes(p.status);
  const dagenOver = p => Math.min(LINK_DAGEN, Math.max(0, Math.ceil((Date.parse(p.link_op) + LINK_DAGEN * 864e5 - Date.now()) / 864e5)));

  function momentTekst(m) {
    if (m.soort === 'link') return `🔗 Link doorgestuurd · door ${E(m.via || 'het comité')}${m.door && m.door !== m.via ? ` <small class="muted">(${E(m.door)})</small>` : ''}`;
    return `${E(SOORT[m.soort] || m.soort)}${m.door ? ` <small class="muted">(${E(m.door)})</small>` : ''}`;
  }
  // The automatic log: what the site saw happen (grey, no ×). door null = the person themselves.
  const KEUZE = { ja: 'ja', misschien: 'misschien', nee: 'helaas niet' };
  // Linked to someone on the list: by the comité (door), or by the site while signing up (same
  // address and name, iedereen_koppel_nieuw()). Without a name but later: a comité member's own card.
  function koppelWie(e, alle) {
    if (e.door) return `door ${E(e.door)}`;
    const in_ = alle.find(x => x.wat === 'ingeschreven');
    return in_ && Math.abs(new Date(e.op) - new Date(in_.op)) > 6e4 ? 'zelf' : 'vanzelf bij het inschrijven: zelfde naam en adres';
  }
  // alle = all events of the same person.
  function gebeurtTekst(e, alle = []) {
    const door = e.door ? ` <small>(${E(e.door)})</small>` : '';
    const t = {
      ingeschreven: `Ingeschreven${KEUZE[e.waarde] ? ` · ${KEUZE[e.waarde]}` : ''}`,
      erbij: `Koos: ${KEUZE[e.waarde] || E(e.waarde)}${e.door ? door : ' <small>(zelf)</small>'}`,
      betaald: 'Betaald', niet_betaald: 'Betaling teruggezet',
      geparkeerd: `Geparkeerd${e.waarde ? `: ${E(e.waarde)}` : ''}`, vrijgegeven: 'Vrijgegeven',
      gekoppeld: `Gekoppeld aan de lijst${e.waarde ? ` (${E(e.waarde)})` : ''} <small>(${koppelWie(e, alle)})</small>`,
      genoemd: `Genoemd op “${E(e.waarde || 'een groepsfoto')}”`,
      uitgeschreven: 'Heeft zichzelf uitgeschreven',
      comite: `In het comité${e.waarde === 'hoofdbeheerder' ? ' (hoofdbeheerder)' : ''}`, comite_weg: 'Uit het comité',
      spel: 'Spelbeheerder geworden', spel_weg: 'Geen spelbeheerder meer',
      op_lijst: `Op de lijst gezet${e.waarde ? ` (${E(e.waarde)})` : ''}`,
      terug: `Mail kwam terug · ${E(e.waarde)}`,
    }[e.wat] || E(e.wat);
    return `⚙\uFE0E ${t}${['erbij', 'gekoppeld'].includes(e.wat) ? '' : door}`;
  }
  const lokaal = t => new Date(t).toLocaleDateString('sv');
  // Events of a person that the site does not store: added to the list, and bounces.
  function afgeleid(p) {
    if (!p) return [];
    return [
      p.bron !== 'uitgeschreven' && { wat: 'op_lijst', waarde: p.bron === 'mail' ? 'mailbestand' : p.door ? `door ${p.door}` : null, op: p.aangemaakt },
      ...(p.adressen || []).filter(a => a.terug_op).map(a => ({ wat: 'terug', waarde: a.adres, op: a.terug_op + 'T12:00:00' })),
    ].filter(Boolean);
  }
  function logboek(log, metLink, gebeurt = []) {
    const regels = [
      ...log.map(m => ({ k: `${m.op}T${(m.aangemaakt || '').slice(11) || '12'}`, html: `<li><span>${datum(m.op)}</span><span>${momentTekst(m)}
        <button class="linkbtn zacht" type="button" data-pk-moment-weg="${E(m.id)}" title="Weghalen" aria-label="Weghalen">×</button></span></li>` })),
      ...gebeurt.map(e => ({ k: new Date(e.op).toISOString(), html: `<li class="pk-auto"><span>${datum(lokaal(e.op))}</span><span>${gebeurtTekst(e, gebeurt)}</span></li>` })),
    ].sort((a, b) => b.k.localeCompare(a.k)).map(r => r.html).join('');
    return `<h4>Logboek <span class="pk-slot">🔒 alleen comité</span></h4>
      <ul class="pk-log">${regels || '<li class="muted">Nog niets.</li>'}</ul>
      <form class="pk-moment"><div class="pk-rij"><select name="soort" aria-label="Soort">${Object.entries(SOORT).filter(([k]) => metLink || k !== 'link')
          .map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select>
        <input type="date" name="op" value="${vandaag()}" max="${vandaag()}" required aria-label="Datum">
        <button class="btn ghost" type="submit">+ Toevoegen</button></div>
        ${metLink ? `<div class="pk-via" hidden>
          <label><input type="radio" name="wie" value="comite" checked> Door iemand van het comité <span class="muted">→ comité heeft contact</span></label>
          <label><input type="radio" name="wie" value="ander"> Door iemand anders: <input name="via" maxlength="60" placeholder="voornaam, bijv. Femke" aria-label="Door wie"></label>
          <small class="muted">Iemand anders = "link onderweg", ${LINK_DAGEN} dagen; daarna weer "gezocht" als het comité geen contact heeft.</small></div>` : ''}
      </form>`;
  }

  function html(p, ctx) {
    kaarten.set(p.id, { p, ctx });
    const { comite } = ctx;
    // One form for name, birth year and (comité) a new address, phone and note: one Opslaan.
    const fid = 'pk-f-' + p.id.replace(/\W/g, '');
    const status = comite
      ? `<div class="pk-stat" role="group" aria-label="Status">${Object.entries(STATUS).map(([k, t]) =>
          `<button type="button" data-pk-status="${k}" class="${p.status === k ? 'on' : ''}" aria-pressed="${p.status === k}">${t}</button>`).join('')}</div>`
      : `<div class="pk-stat"><span class="on">${STATUS[p.status] || p.status}</span></div>`;
    const link = linkOnderweg(p) || (comite && p.link_naam)
      ? `🔗 ${E(p.link_naam)} stuurt de link door (sinds ${datumKort(p.link_op)}, nog ${dagenOver(p)} ${dagenOver(p) === 1 ? 'dag' : 'dagen'}). <button class="linkbtn" type="button" data-pk-link-weg>Weghalen</button>`
      : !comite && !['comite', 'nee'].includes(p.status) ? `<button class="linkbtn" type="button" data-pk-link-ik>🔗 Ik stuur de link door</button>` : '';
    const adres = a => `<li>${a.terug_op ? `<s>${E(a.adres)}</s> <small class="muted">kwam terug</small>` : E(a.adres)}
      <button class="linkbtn zacht" type="button" data-pk-adres="${E(a.adres)}" data-actie="${a.terug_op ? 'niet_terug' : 'terug'}">${a.terug_op ? 'toch niet terug' : 'mail kwam terug'}</button>
      <button class="linkbtn zacht" type="button" data-pk-adres="${E(a.adres)}" data-actie="weg">weghalen</button></li>`;
    const adressen = (p.adressen || []).slice().sort((a, b) => !!a.terug_op - !!b.terug_op);
    return `<div class="pk" data-pk="${E(p.id)}">
      <div class="pk-vol">
        <h4>Status</h4>${status}
        ${link || comite ? `<p class="pk-link">${link}${comite ? `${link ? ' · ' : ''}<button class="linkbtn" type="button" data-pk-link>🔗 Link doorgestuurd…</button>` : ''}</p>` : ''}
        <p class="muted pk-uitleg">${comite ? 'De status zet zichzelf na een mail, een teruggekomen mail of een link van het comité; je kunt hem altijd zelf kiezen.'
          : 'Alleen het comité zet de status.'}
          ${p.bron === 'mail' ? `Uit het mailbestand van het comité (${datum(p.aangemaakt)}).`
            : p.bron === 'uitgeschreven' ? `Heeft zich op ${datum(p.aangemaakt)} zelf uitgeschreven; alleen de naam is bewaard, zodat we niet opnieuw uitnodigen.`
            : `Toegevoegd ${p.door ? `door ${E(p.door)} ` : ''}op ${datum(p.aangemaakt)}.`}</p>
      </div>
      <div>
        <h4>Gegevens</h4>
        <form class="pk-gegevens" id="${fid}"><div class="pk-velden">
          <label>Voornaam<input name="voornaam" maxlength="60" value="${E(p.voornaam)}" required></label>
          <label>Achternaam<input name="achternaam" maxlength="80" value="${E(p.achternaam || '')}"></label>
          <label>Bijnaam<input name="bijnaam" maxlength="40" value="${E(p.bijnaam || '')}"></label>
          <label>Geboortejaar<input name="geboortejaar" inputmode="numeric" maxlength="4" value="${p.geboortejaar || ''}"></label></div></form>
        <h4 style="margin-top:14px">Foto's</h4>
        ${ctx.fotos || '<p class="muted" style="margin:0">Op geen foto.</p>'}
      </div>
      <div>${comite ? `
        <h4>Contact <span class="pk-slot">🔒 alleen comité</span></h4>
        <ul class="pk-adressen">${adressen.map(adres).join('') || '<li class="muted">Geen adres.</li>'}</ul>
        <label>Adres toevoegen<input type="email" name="adres" form="${fid}" maxlength="200" placeholder="naam@voorbeeld.nl"></label>
        <label>Telefoon<input name="telefoon" form="${fid}" maxlength="40" value="${E(p.telefoon || '')}"></label>
        <label>Notitie<textarea name="notitie" form="${fid}" class="pk-notitie" maxlength="2000" rows="2" placeholder="bijv. broer van Femke, woont in Eindhoven">${E(p.notitie || '')}</textarea></label>
        <div style="margin-top:14px">${logboek(ctx.log || [], true, [...(ctx.gebeurt || []), ...afgeleid(p)])}</div>` : ''}
      </div>
      <div class="pk-vol pk-rij pk-opslaan"><button class="btn" type="submit" form="${fid}">Opslaan</button>
        <span class="muted" data-pk-gewijzigd hidden>Nog niet opgeslagen</span></div>
      <div class="pk-vol pk-acties">
        ${ctx.anderen?.length ? `<select data-pk-samen aria-label="Samenvoegen met"><option value="">Samenvoegen met…</option>${ctx.anderen.map(([id, n]) => `<option value="${E(id)}">${E(n)}</option>`).join('')}</select>` : ''}
        ${comite && ctx.regs?.length ? `<select data-pk-koppel aria-label="Koppelen aan inschrijving"><option value="">Koppelen aan inschrijving…</option>${ctx.regs.map(([id, n]) => `<option value="${E(id)}">${E(n)}</option>`).join('')}</select>` : ''}
        <button class="btn danger" type="button" data-pk-weg>Weghalen…</button>
      </div></div>`;
  }

  // Someone who signed up: details live at Inschrijvingen; here the faces and the log.
  function inschrijving(r, ctx) {
    kaarten.set(r.id, { r, ctx });
    return `<div class="pk" data-pk="${E(r.id)}">
      <div>
        <p style="margin:0">${E(r.email)}</p>
        <form class="pk-gegevens pk-ins" id="pk-f-${E(r.id.replace(/\W/g, ''))}" style="margin-top:10px">
          <label>Notitie <span class="pk-slot">🔒 alleen comité</span><textarea name="notitie" class="pk-notitie" maxlength="2000" rows="2" placeholder="bijv. betaalt contant op de dag zelf">${E(ctx.notitie || '')}</textarea></label>
          <div class="pk-rij"><button class="btn" type="submit">Opslaan</button> <span class="muted" data-pk-gewijzigd hidden>Nog niet opgeslagen</span></div></form>
        <h4 style="margin-top:14px">Foto's</h4>
        ${ctx.fotos || '<p class="muted" style="margin:0">Op geen foto.</p>'}
      </div>
      <div>${logboek(ctx.log || [], false, ctx.gebeurt || [])}</div></div>`;
  }

  const naam = p => Reunie.naam(p);
  function koppel(el, opties) {
    async function actie(knop, fn) {
      knop.disabled = true;
      const c = kaartVan(knop), f = c?.k.querySelector('form.pk-gegevens');
      try {
        if (f && f !== knop.form && gewijzigd(f, c)) await bewaar(f, c);
        await fn(); await opties.klaar();
      }
      catch (err) { alert('Dat lukte niet: ' + err.message); knop.disabled = false; }
    }
    const kaartVan = t => { const k = t.closest('[data-pk]'); return k ? { k, id: k.dataset.pk, ...kaarten.get(k.dataset.pk) } : null; };
    const groei = t => { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 2, 400) + 'px'; };

    // What the form would change, compared with the card as drawn; null = nothing. A registration's
    // card only has a note.
    function wijzigingen(f, c) {
      const v = n => f.elements[n] ? f.elements[n].value.trim() : null;
      if (f.classList.contains('pk-ins')) return v('notitie') !== (c.ctx.notitie || '').trim() ? { ins: true } : null;
      const p = c.p;
      const jaar = v('geboortejaar');
      const geg = v('voornaam') !== p.voornaam || v('achternaam') !== (p.achternaam || '') || v('bijnaam') !== (p.bijnaam || '')
        || jaar !== String(p.geboortejaar || '');
      const contact = f.elements.notitie && (v('telefoon') !== (p.telefoon || '') || v('notitie') !== (p.notitie || '').trim());
      const adres = v('adres') || '';
      return geg || contact || adres ? { geg, contact, adres, jaar } : null;
    }
    const gewijzigd = (f, c) => !!wijzigingen(f, c);
    async function bewaar(f, c) {
      const w = wijzigingen(f, c);
      if (!w) return;
      if (w.ins) return Data.deelnemerNotitie(c.id, f.elements.notitie.value);
      if (!f.voornaam.value.trim()) { f.voornaam.focus(); throw new Error('vul in elk geval een voornaam in.'); }
      if (w.jaar && !/^(19|20)\d\d$/.test(w.jaar)) { f.geboortejaar.focus(); throw new Error('vul een geboortejaar in, zoals 1985, of laat het leeg.'); }
      if (w.adres && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(w.adres)) { f.elements.adres.focus(); throw new Error('dit e-mailadres klopt niet helemaal.'); }
      if (w.geg) await Data.speurBewerkPersoon(c.id, { voornaam: f.voornaam.value, achternaam: f.achternaam.value, bijnaam: f.bijnaam.value,
        status: null, geboortejaar: w.jaar ? +w.jaar : 0 });
      if (w.contact) await Data.speurContact(c.id, { email: '', telefoon: f.elements.telefoon.value, notitie: f.elements.notitie.value });
      if (w.adres) await Data.adresZet(c.id, w.adres, 'toevoegen');
    }

    el.addEventListener('input', e => {
      if (e.target.classList.contains('pk-notitie')) groei(e.target);
      const f = e.target.form, c = f?.classList.contains('pk-gegevens') && kaartVan(f);
      if (c) c.k.querySelector('[data-pk-gewijzigd]').hidden = !gewijzigd(f, c);
    });
    el.addEventListener('click', e => {
      const b = e.target.closest('button');
      const c = b && kaartVan(b);
      if (!c) return;
      const { id, p, k } = c;
      if (b.dataset.pkStatus) {
        if (b.dataset.pkStatus === p.status) return;
        return actie(b, () => Data.speurBewerkPersoon(id, { voornaam: p.voornaam, achternaam: p.achternaam || '', bijnaam: p.bijnaam || '',
          geboortejaar: null, status: b.dataset.pkStatus }));
      }
      if ('pkLinkWeg' in b.dataset) return actie(b, () => Data.speurLink(id, false));
      if ('pkLinkIk' in b.dataset) return actie(b, () => Data.speurLink(id, true));
      if ('pkLink' in b.dataset) {
        const f = k.querySelector('.pk-moment');
        f.soort.value = 'link'; f.soort.dispatchEvent(new Event('change', { bubbles: true }));
        f.scrollIntoView({ block: 'nearest' }); f.soort.focus();
        return;
      }
      if (b.dataset.pkMomentWeg) {
        if (!confirm('Deze regel uit het logboek halen?')) return;
        return actie(b, () => Data.contactWeg({ moment: b.dataset.pkMomentWeg }));
      }
      if (b.dataset.pkAdres) {
        if (b.dataset.actie === 'weg' && !confirm(`${b.dataset.pkAdres} weghalen?`)) return;
        return actie(b, () => Data.adresZet(id, b.dataset.pkAdres, b.dataset.actie));
      }
      if ('pkWeg' in b.dataset) {
        const n = c.ctx.nFotos || 0;
        if (!confirm(`${naam(p)} weghalen?${n ? ` De naam verdwijnt ook bij ${n === 1 ? 'het gezicht' : `${n} gezichten`} op de foto's.` : ''}${c.ctx.comite && (p.adressen?.length || p.telefoon || p.notitie || c.ctx.log?.length) ? ' De contactgegevens en het logboek gaan ook weg.' : ''}`)) return;
        opties.sluit?.(id);
        return actie(b, () => Data.speurVerwijderPersoon(id));
      }
    });
    el.addEventListener('change', e => {
      const t = e.target, c = kaartVan(t);
      if (!c) return;
      if (t.name === 'soort' && t.form?.classList.contains('pk-moment')) {
        const via = t.form.querySelector('.pk-via');
        if (via) via.hidden = t.value !== 'link';
        return;
      }
      if (t.name === 'via' || (t.name === 'wie' && t.value === 'ander')) { t.form.querySelector('input[value=ander]').checked = true; if (t.name === 'wie') t.form.via.focus(); return; }
      if (!t.matches('select[data-pk-samen], select[data-pk-koppel]') || !t.value) return;
      const { id, p, ctx } = c;
      if ('pkSamen' in t.dataset) {
        const naar = ctx.anderen.find(([x]) => x === t.value);
        if (!confirm(`${naam(p)} samenvoegen met ${naar[1]}? Alles van ${naam(p)} gaat naar ${naar[1]}.`)) { t.value = ''; return; }
        opties.sluit?.(id); opties.open?.(naar[0]);
        return actie(t, () => Data.speurSamenvoegen(id, naar[0]));
      }
      const r = ctx.regs.find(([x]) => x === t.value);
      if (!confirm(`${naam(p)} is ${r[1]}, die zich heeft ingeschreven? Bij de foto's staat dan "doet mee"; het logboek en de notitie gaan mee naar de inschrijving, de adressen gaan weg.`)) { t.value = ''; return; }
      opties.sluit?.(id); opties.open?.(r[0]);
      actie(t, () => Data.speurKoppel(id, r[0]));
    });
    el.addEventListener('submit', e => {
      const f = e.target, c = kaartVan(f);
      if (!c) return;
      e.preventDefault();
      const { id, p } = c, knop = f.querySelector('button[type=submit]');
      if (f.classList.contains('pk-moment')) {
        if (f.soort.value === 'link') {
          const ander = f.wie.value === 'ander', via = f.via.value.trim();
          if (ander && !via) { alert('Vul in wie de link doorstuurde.'); return f.via.focus(); }
          return actie(knop, () => Data.speurLinkComite(id, ander ? via : '', f.op.value));
        }
        return actie(knop, () => Data.contactMarkeer([id], f.soort.value, f.op.value));
      }
      if (f.classList.contains('pk-gegevens')) {
        const k = e.submitter || c.k.querySelector(`button[form="${f.id}"]`);
        return actie(k, () => bewaar(f, c));
      }
    });
    // For the list around the cards: are there unsaved edits in the card inside root, and save them
    // (true = something was saved; throws with the reason when it cannot be saved).
    const kaartIn = root => { const f = root?.querySelector('form.pk-gegevens'), c = f && kaartVan(f); return c ? { f, c } : null; };
    return {
      gewijzigd: root => { const x = kaartIn(root); return !!x && gewijzigd(x.f, x.c); },
      async bewaar(root) { const x = kaartIn(root); if (!x || !gewijzigd(x.f, x.c)) return false; await bewaar(x.f, x.c); return true; },
    };
  }
  // After drawing: let the notes fit their text.
  const pas = el => el.querySelectorAll('.pk-notitie').forEach(t => { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 2, 400) + 'px'; });

  return { html, inschrijving, koppel, pas, STATUS, SOORT, linkOnderweg, momentTekst, gebeurtTekst };
})();
