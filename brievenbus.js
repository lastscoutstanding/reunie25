// Brievenbus: a participant sends the comité a message. It arrives at Beheer > Overleg as the
// conversation of that person; answers come back on mijn.html (and by mail the next morning).
//   Brievenbus.knop(tekst, vraag): HTML for a link-button; vraag 'fotos' = asks for more photos.
//   Brievenbus.open({ vraag }): opens the window (any element with data-brief does that too).
// Loaded by nav.js for logged-in users; pages that need it at once load it themselves.
window.Brievenbus = window.Brievenbus || (() => {
  const E = Reunie.esc;
  const VOORZET = { fotos: 'Mag ik meer foto\'s delen? Ik zit aan het maximum.' };
  const knop = (tekst = '✉️ Stuur het comité een bericht', vraag = '') =>
    `<button class="linkbtn" type="button" data-brief="${E(vraag)}">${E(tekst)}</button>`;

  let dlg = null, vraagNu = null;
  function maak() {
    document.body.insertAdjacentHTML('beforeend', `<dialog id="brief" class="card dialoog">
      <form method="dialog" id="brief-form">
        <h3 style="margin:0 0 6px">✉️ Bericht aan het comité</h3>
        <p class="muted" style="margin:0 0 10px;font-size:14px" id="brief-uitleg">Alleen het reüniecomité leest dit. Je krijgt antwoord op <a href="mijn.html#brieven">Mijn inschrijving</a>, en we mailen je als er antwoord is.</p>
        <textarea id="brief-tekst" maxlength="1000" style="min-height:120px;width:100%" placeholder="Wat wil je vragen of zeggen?" aria-label="Je bericht"></textarea>
        <p class="err" id="brief-fout" hidden></p>
        <p class="note ok" id="brief-klaar" hidden></p>
        <div class="acties">
          <button class="btn ghost" value="nee" type="submit" formnovalidate id="brief-dicht">Annuleren</button>
          <button class="btn" value="ja" type="submit" id="brief-ok">Versturen</button>
        </div>
      </form>
    </dialog>`);
    dlg = document.getElementById('brief');
    document.getElementById('brief-form').addEventListener('submit', async e => {
      if (e.submitter?.value !== 'ja') return;
      e.preventDefault();
      const veld = document.getElementById('brief-tekst'), tekst = veld.value.trim(), ok = document.getElementById('brief-ok');
      const fout = document.getElementById('brief-fout');
      if (!tekst) return veld.focus();
      ok.disabled = true; fout.hidden = true;
      try {
        await Data.stuurBrief(tekst, vraagNu);
        veld.value = ''; veld.hidden = true; ok.hidden = true;
        document.getElementById('brief-dicht').textContent = 'Sluiten';
        const klaar = document.getElementById('brief-klaar');
        klaar.innerHTML = 'Verstuurd! Het comité leest het zo snel mogelijk. Het antwoord komt op <a href="mijn.html#brieven">Mijn inschrijving</a>.';
        klaar.hidden = false;
        document.dispatchEvent(new CustomEvent('brief-verstuurd'));
      } catch (err) { fout.textContent = err.message; fout.hidden = false; }
      ok.disabled = false;
    });
  }

  async function open({ vraag = null } = {}) {
    if (!dlg) maak();
    vraagNu = vraag || null;
    const veld = document.getElementById('brief-tekst');
    veld.hidden = false; veld.value = VOORZET[vraag] || '';
    document.getElementById('brief-ok').hidden = false;
    document.getElementById('brief-dicht').textContent = 'Annuleren';
    document.getElementById('brief-fout').hidden = true;
    document.getElementById('brief-klaar').hidden = true;
    // Comité members without a registration write in Overleg instead.
    const ik = await Data.ik().catch(() => null);
    if (!ik) {
      veld.hidden = true; document.getElementById('brief-ok').hidden = true;
      document.getElementById('brief-dicht').textContent = 'Sluiten';
      const klaar = document.getElementById('brief-klaar');
      klaar.innerHTML = Data.ingelogd() && await Data.beheerder().catch(() => false)
        ? 'Je zit zelf in het comité: schrijf in <a href="beheer.html#overleg">Beheer → Overleg</a>.'
        : 'Alleen wie meedoet kan het comité hier een bericht sturen. Mail anders naar <a href="mailto:reunie@scoutingbrandevoort.nl">reunie@scoutingbrandevoort.nl</a>.';
      klaar.hidden = false;
    }
    dlg.showModal();
    if (!veld.hidden) { veld.focus(); veld.setSelectionRange(veld.value.length, veld.value.length); }
  }

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-brief]');
    if (!b) return;
    e.preventDefault();
    open({ vraag: b.dataset.brief || null });
  });

  return { knop, open };
})();
