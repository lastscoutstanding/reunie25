// Header, navigation and footer for every page. Pages have <header id="kop"> and
// <footer id="voet">; load after reunie.js and data.js.
(() => {
  const PAGINAS = [
    ['index.html', 'Home'],
    ['programma.html', 'Programma'],
    ['deelnemers.html', 'Wie doen er mee?'],
    ['kampvuur.html', 'Kampvuur<span class="vlag" id="vlag-kampvuur" hidden></span>'],
    ['vragen.html', 'Vragen &amp; contact'],
  ];
  const hier = location.pathname.split('/').pop() || 'index.html';
  const ingelogd = Data.ingelogd();
  // Pages in a row (one swipeable row on phones), plus a button on the right that stays put.
  const links = ingelogd ? PAGINAS : [...PAGINAS, ['inschrijven.html', 'Doe mee']];
  const [ctaHref, ctaLang, ctaKort] = ingelogd ? ['mijn.html', 'Mijn inschrijving', 'Mijn'] : ['inloggen.html', 'Inloggen', 'Inloggen'];
  const link = (href, tekst, cls = '') =>
    `<a href="${href}" class="${[cls, href === hier ? 'on' : ''].join(' ').trim()}"${href === hier ? ' aria-current="page"' : ''}>${tekst}</a>`;
  const menu = links.map(([href, tekst]) => link(href, tekst)).join('');
  const cta = link(ctaHref, `<span class="lang">${ctaLang}</span><span class="kort">${ctaKort}</span><span class="vlag" id="vlag-mijn" hidden></span> →`, 'cta');

  const demo = Data.DEMO
    ? `<div class="demo">Testversie: inschrijvingen blijven alleen in deze browser, de inlogcode is ${Data.DEMO_CODE}. Namen van anderen zijn verzonnen.</div>`
    : '';

  $('kop').outerHTML = `${demo}<header class="band"><div class="in">
      <a class="brand" href="index.html"><img src="logo-wit.svg" alt="Logo Scouting Brandevoort">
        <span class="t">25 jaar Scouting Brandevoort<small>Reünie · zondag 23 mei 2027 · de Brandnetel</small></span></a>
    </div></header>
    <div class="strip"><div class="in"><nav aria-label="Menu">${menu}</nav>${cta}</div></div>`;

  // Phones: show the current page and fade an edge while there is more to swipe to that side.
  const nav = document.querySelector('.strip nav');
  const rand = () => {
    nav.classList.toggle('terug', nav.scrollLeft > 4);
    nav.classList.toggle('meer', nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 4);
  };
  const opDeHuidige = () => {
    const on = nav.querySelector('a.on');
    if (on && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = on.offsetLeft - nav.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2;
    rand();
  };
  nav.addEventListener('scroll', rand, { passive: true });
  addEventListener('resize', rand);
  opDeHuidige();

  // Kampvuur: yellow number for new messages by others since you last opened Kletsen (kept in this
  // browser by kampvuur.html; on a first visit the last 7 days count). Skipped when Kletsen was opened meanwhile.
  if (ingelogd) {
    const lees = () => { try { return localStorage.getItem('reunie25.kampvuur.gezien'); } catch { return null; } };
    const was = lees(), sinds = was || new Date(Date.now() - 7 * 864e5).toISOString();
    Data.nieuweReacties(sinds).then(n => {
      const v = $('vlag-kampvuur');
      if (!v || !n || lees() !== was || (hier === 'kampvuur.html' && location.hash === '#kletsen')) return;
      v.textContent = n; v.title = `${n} nieuw bij Kletsen`; v.hidden = false;
      // Kampvuur opens on Herinneringen; with something new the menu link goes straight to Kletsen.
      const a = v.closest('a'); if (a) a.href = 'kampvuur.html#kletsen';
      opDeHuidige();
    }).catch(() => {});
  }

  // Brievenbus: a yellow number at "Mijn" for answers of the comité not read yet (mijn.html#brieven).
  // brievenbus.js (the window "Bericht aan het comité") is loaded here unless the page loads it itself.
  if (ingelogd) {
    Data.nieuweAntwoorden().then(n => {
      const v = $('vlag-mijn');
      if (!v || !n || (hier === 'mijn.html')) return;
      v.textContent = n; v.title = `${n} ${n === 1 ? 'antwoord' : 'antwoorden'} van het comité`; v.hidden = false;
      v.closest('a').href = 'mijn.html#brieven';
    }).catch(() => {});
    const laadBrief = () => {
      if (window.Brievenbus) return;
      const s = document.createElement('script');
      s.src = 'brievenbus.js';
      document.body.appendChild(s);
    };
    document.readyState === 'loading' ? addEventListener('DOMContentLoaded', laadBrief) : laadBrief();
  }

  // Comité members get a "Beheer" link at the end of the row, with a yellow number for what is new. They also get the
  // overleg buttons (overleg.js), loaded here unless the page loads it itself.
  // Spelbeheerders (Speurtocht) get the link too, without number and overleg.
  if (ingelogd) Data.beheerder().then(async ja => {
    if (!ja) {
      if (await Data.spelbeheerder().catch(() => false)) { nav.insertAdjacentHTML('beforeend', link('beheer.html', 'Beheer')); opDeHuidige(); }
      return;
    }
    nav.insertAdjacentHTML('beforeend', link('beheer.html', 'Beheer<span class="vlag" id="vlag-beheer" hidden></span>'));
    opDeHuidige();
    // Yellow number = new for you since you last looked: overleg plus stories and photos to review.
    // Beheer keeps it up to date itself while you read there.
    if (window.eigenVlagBeheer) window.eigenVlagBeheer();
    else Data.nieuwVoorMij().then(n => {
      const v = $('vlag-beheer'), t = n.overleg + n.beoordelen_nieuw;
      if (!v || !t || window.eigenVlagBeheer) return;
      v.textContent = t; v.title = `${t} nieuw voor jou`; v.hidden = false;
    });
    // Wait until the page's own scripts ran: it may load overleg.js itself.
    const laad = () => {
      if (typeof Overleg !== 'undefined') return;
      const s = document.createElement('script');
      s.src = 'overleg.js';
      document.body.appendChild(s);
    };
    document.readyState === 'loading' ? addEventListener('DOMContentLoaded', laad) : laad();
  });

  const icon = document.createElement('link');
  icon.rel = 'icon'; icon.type = 'image/svg+xml'; icon.href = 'logo.svg';
  document.head.appendChild(icon);

  $('voet').innerHTML = `Reünie 25 jaar Scouting Brandevoort · zondag 23 mei 2027 · blokhut de Brandnetel, Helmond<br>
    <a href="vragen.html#contact">Contact</a> · <a href="privacy.html">Privacy</a> · <a href="over.html">Over deze site</a> · geen cookies, geen tracking · Scobra, sinds 2001`;
})();
