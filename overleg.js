// Overleg for comité members: a button next to a participant, story, photo or page that
// opens the conversation about it, or starts one. Load after reunie.js, data.js and nav.js;
// nav.js loads it by itself for comité members on pages that do not. Others never see it.
const Overleg = (() => {
  const E = Reunie.esc;
  const PICTO = { vrij: '💬', deelnemer: '👤', verhaal: '📝', foto: '📷', pagina: '📄', brief: '✉️' };
  const SOORT = { vrij: 'Vrij onderwerp', deelnemer: 'Deelnemer', verhaal: 'Herinnering', foto: 'Foto', pagina: 'Pagina', brief: 'Brievenbus' };
  const hier = location.pathname.split('/').pop() || 'index.html';
  let lijst = [], comite = false;

  async function herlaad() {
    lijst = await Data.overleg().catch(() => lijst);
    return lijst;
  }
  // Resolves to true for comité members, once their conversations are loaded.
  const klaar = (async () => {
    if (!Data.ingelogd()) return false;
    comite = await Data.beheerder().catch(() => false);
    if (comite) await herlaad();
    return comite;
  })();

  // "📝 Herinnering: De verdwenen pan"
  const onderwerp = (soort, naam) => `${PICTO[soort] || '💬'} ${soort === 'vrij' ? SOORT.vrij : `${SOORT[soort]}: ${naam || '?'}`}`;
  const status = s => `<span class="st ${E(s)}">${E(s)}</span>`;

  // Conversations about an item that are still running (not done): hot first, then newest.
  const lopend = (soort, ref) => lijst.filter(g => g.soort === soort && g.ref === String(ref) && g.status !== 'done')
    .sort((a, b) => (a.status === 'hot' ? 0 : 1) - (b.status === 'hot' ? 0 : 1) || b.bijgewerkt.localeCompare(a.bijgewerkt));

  // Button for an item: '' for non-comité (or before klaar). No running conversation: start one.
  // One: a link to it. More: a link to Overleg filtered on this item. Both with "+" for a new one.
  function knop(soort, ref, naam, tekst = 'Bespreek') {
    if (!comite) return '';
    const start = (label, titel, cls = '') => `<button type="button" class="praat${cls}" title="${titel}" data-ov-soort="${E(soort)}" data-ov-ref="${E(ref)}" data-ov-naam="${E(naam || '')}">${label}</button>`;
    const l = lopend(soort, ref);
    if (!l.length) return start(`💬 ${E(tekst)}`, 'Overleg starten');
    const [href, label, titel] = l.length === 1
      ? [`beheer.html#overleg-${E(l[0].id)}`, `💬 Overleg ${status(l[0].status)}`, E(l[0].titel)]
      : [`beheer.html?over=${encodeURIComponent(soort + ':' + ref)}#overleg`,
         `💬 ${l.length} gesprekken${l.some(g => g.status === 'hot') ? ' ' + status('hot') : ''}`, 'Alle lopende gesprekken hierover'];
    return `<span class="praat-groep"><a class="praat" href="${href}" title="${titel}">${label}</a>${start('+', 'Nieuw gesprek hierover', ' plus')}</span>`;
  }

  // ---- dialog "Nieuw overleg" ----
  let nieuw = null;
  function dialoog() {
    let d = document.getElementById('ov-dlg');
    if (d) return d;
    document.body.insertAdjacentHTML('beforeend', `<dialog id="ov-dlg" class="card dialoog">
      <form method="dialog" id="ov-form" novalidate>
        <h3 style="margin:0 0 8px">Nieuw overleg</h3>
        <p style="margin:0 0 10px">Over: <span class="ond" id="ov-ond"></span></p>
        <label>Onderwerp<input id="ov-titel" maxlength="80" autocomplete="off" placeholder="bijv. Klopt dit jaartal?" required></label>
        <label style="margin-top:10px"><span>Eerste bericht <span class="muted" style="font-weight:400">(optioneel)</span></span><textarea id="ov-tekst" maxlength="1000" style="min-height:90px"></textarea></label>
        <label class="check" style="margin-top:10px"><input type="checkbox" id="ov-hot"> <span>Meteen op ${status('hot')} zetten</span></label>
        <p class="muted" style="font-size:13px;margin:8px 0 0">Alleen het comité ziet dit overleg.</p>
        <p class="err" id="ov-fout" hidden></p>
        <div class="acties">
          <button class="btn ghost" value="nee" type="submit" formnovalidate>Annuleren</button>
          <button class="btn" value="ja" type="submit" id="ov-ok">Starten</button>
        </div>
      </form>
    </dialog>`);
    d = document.getElementById('ov-dlg');
    document.getElementById('ov-form').addEventListener('submit', async e => {
      if (e.submitter?.value !== 'ja') return;
      e.preventDefault();
      const titel = document.getElementById('ov-titel').value.trim(), fout = document.getElementById('ov-fout');
      fout.hidden = !!titel; fout.textContent = 'Geef het overleg een onderwerp.';
      if (!titel) return;
      const ok = document.getElementById('ov-ok');
      ok.disabled = true;
      try {
        const id = await Data.startOverleg({ ...nieuw, titel, tekst: document.getElementById('ov-tekst').value,
          status: document.getElementById('ov-hot').checked ? 'hot' : 'open' });
        await herlaad();
        d.close();
        location.href = 'beheer.html#overleg-' + id;
      } catch (err) { fout.textContent = err.message; fout.hidden = false; }
      ok.disabled = false;
    });
    return d;
  }

  function start(soort = 'vrij', ref = null, naam = null) {
    nieuw = { soort, ref, ref_naam: naam };
    const d = dialoog();
    document.getElementById('ov-ond').textContent = onderwerp(soort, naam);
    document.getElementById('ov-titel').value = ''; document.getElementById('ov-tekst').value = '';
    document.getElementById('ov-hot').checked = false; document.getElementById('ov-fout').hidden = true;
    d.showModal();
  }

  document.addEventListener('click', e => {
    const b = e.target.closest('button[data-ov-soort]');
    if (b) start(b.dataset.ovSoort, b.dataset.ovRef, b.dataset.ovNaam);
  });

  // Every page except Beheer: a line above the footer to talk about this page.
  klaar.then(ja => {
    if (!ja || hier === 'beheer.html') return;
    const naam = document.title.split(' · ')[0].replace(/^Reünie 25 jaar Scouting Brandevoort$/, 'Home');
    document.getElementById('voet')?.insertAdjacentHTML('beforebegin',
      `<div class="paginavoet">Comité: ${knop('pagina', hier, naam, 'Overleg over deze pagina')}</div>`);
  });

  return { klaar, knop, start, herlaad, lijst: () => lijst, onderwerp, status, PICTO };
})();
