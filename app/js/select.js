// Room selection on Timeline, Map and List: clicking (or Enter/Space on) a room makes it the selected room.
// The right panel then shows that room, the row is highlighted, and ?room=<id> is kept in the URL.
(function () {
  const App = (window.App = window.App || {});
  App.afterRender = App.afterRender || [];

  const STATUS = {
    free:     ['lucide:check-circle', 'bg-status-free/10 text-status-free border border-status-free/30'],
    reserved: ['lucide:calendar-clock', 'bg-status-reserved/10 text-status-reserved border border-status-reserved/30'],
    occupied: ['lucide:users', 'bg-status-occupied/10 text-status-occupied border border-status-occupied/30'],
    ghost:    ['lucide:ghost', 'bg-amber-50 text-status-ghost border border-status-ghost/30 border-dashed'],
    offline:  ['lucide:wifi-off', 'bg-bg text-text-secondary border border-border border-dashed'],
  };
  const BADGE = 'px-3 py-1.5 rounded-md flex items-center gap-1.5 font-semibold text-sm';

  const style = document.createElement('style');
  style.textContent = `
    [data-room] { cursor: pointer; }
    div[data-room].is-selected, div[data-room].is-selected > div:first-child, tr[data-room].is-selected { background: #E6EEF9; }
    div[data-room].is-selected [data-field$=".id"], tr[data-room].is-selected [data-field$=".room"] { color: #0B3A7A; }
    tr[data-room].is-selected td:first-child { box-shadow: inset 4px 0 0 #0B3A7A; }
    g.room.is-selected > rect { stroke: #0B3A7A !important; stroke-width: 5; }
    [data-room]:focus-visible { outline: 2px solid #0B3A7A; outline-offset: -2px; }
    #right-panel-book-btn[aria-disabled="true"] { opacity: .55; cursor: not-allowed; }
    @keyframes book-shake { 0%, 100% { transform: translateX(0); } 20%, 60% { transform: translateX(-6px); } 40%, 80% { transform: translateX(6px); } }
    .is-shaking { animation: book-shake .4s ease-in-out; }
    @media (prefers-reduced-motion: reduce) { .is-shaking { animation: none; } }`;
  document.head.appendChild(style);

  // Why the selected room cannot be booked right now, or null if it can:
  // - full: the head count reached the seat count (people without a booking do not block a booking for later);
  // - ghost: it is still booked until the empty booking is released automatically.
  const num = v => { const n = parseFloat(v); return window.APP_CONFIG.useStubs ? Math.abs(n) : n; }; // stubs are negative
  function bookingBlock(r) {
    if (r.status === 'ghost') return `Still booked. You can book it after auto-release in ${r.releasesIn ?? 'a few minutes'}.`;
    const people = num(r.people), seats = num(r.capacity ?? r.seats);
    return seats > 0 && people >= seats ? 'This room is full right now. Choose another room.' : null;
  }
  App.bookingBlock = bookingBlock; // the list page's per-row "Book" buttons use the same rule (live-view.js)

  const book = document.getElementById('right-panel-book-btn');
  const bookHint = book && book.nextElementSibling && book.nextElementSibling.tagName === 'P' ? book.nextElementSibling : null;
  const hintText = bookHint ? bookHint.textContent : '';
  if (book) {
    book.addEventListener('click', e => {
      if (book.getAttribute('aria-disabled') !== 'true') return;
      e.preventDefault();
      book.classList.remove('is-shaking');
      void book.offsetWidth; // restart the animation on every attempt
      book.classList.add('is-shaking');
    });
    book.addEventListener('animationend', () => book.classList.remove('is-shaking'));
  }

  const roomOf = el => App.get(App.data, el.dataset.room) || {};
  const idOf = el => { const r = roomOf(el); return r.id ?? r.room; };

  function show(el) {
    for (const other of document.querySelectorAll('[data-room].is-selected')) other.classList.remove('is-selected');
    if (!el) return;
    el.classList.add('is-selected');

    const r = roomOf(el);
    const pick = v => (v == null ? '-' : v); // missing value -> stub dash
    App.data.selected = {
      ...App.data.selected,
      id: pick(r.id ?? r.room), type: pick(r.type), floor: pick(r.floor), statusLabel: pick(r.statusLabel),
      people: pick(r.people), releasesIn: pick(r.releasesIn), emptyMinutes: pick(r.emptyMinutes),
      releasesAt: r.releasesAt, releaseTotalSec: r.releaseTotalSec, // live countdown (live-view.js)
      noiseLevel: r.noiseLevel, noiseDb: r.noiseDb, noiseLabel: r.noiseLabel, voice: r.voice, // noise panel (live-view.js)
      noiseScale: r.noiseScale, camera: r.camera, cameraLabel: r.cameraLabel,
    };
    App.render(App.data);
    if (App.paintNoise) App.paintNoise(App.data);

    const badge = document.getElementById('panel-status');
    const st = STATUS[r.status];
    if (badge && st) {
      badge.className = `${st[1]} ${BADGE}`;
      const icon = badge.querySelector('iconify-icon');
      if (icon) icon.setAttribute('icon', st[0]);
    }
    const ghost = document.getElementById('panel-ghost');
    if (ghost && r.status) ghost.style.display = r.status === 'ghost' ? '' : 'none';

    if (book) {
      const blocked = bookingBlock(r);
      book.setAttribute('href', `booking.html?room=${encodeURIComponent(idOf(el))}`);
      book.setAttribute('aria-disabled', String(!!blocked));
      if (bookHint) {
        bookHint.textContent = blocked || hintText;
        bookHint.classList.toggle('text-status-occupied', !!blocked);
      }
    }
  }

  function select(el) {
    App.state.room = idOf(el);
    const q = new URLSearchParams(location.search);
    q.set('room', App.state.room);
    history.replaceState(null, '', `${location.pathname}?${q}`);
    if (App.syncLinks) App.syncLinks();
    show(el);
  }

  // Keyboard access for rows (map rooms already have tabindex/role).
  for (const el of document.querySelectorAll('[data-room]')) {
    if (!el.hasAttribute('tabindex')) { el.setAttribute('tabindex', '0'); el.setAttribute('role', 'button'); }
  }

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-room]');
    if (!el || e.target.closest('a, button, select')) return; // links/buttons inside a row keep their own action
    select(el);
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const el = e.target.closest && e.target.closest('[data-room]');
    if (!el || e.target !== el) return;
    e.preventDefault();
    select(el);
  });

  // After each data load keep the same room selected: the one chosen by the user, else the one already shown
  // (so a ghost room that just got released stays in the panel), else the room the data marks as selected.
  let shownId = null;
  App.afterRender.push(data => {
    const rooms = [...document.querySelectorAll('[data-room]')];
    const byId = id => id != null && rooms.find(el => idOf(el) === id);
    const target = byId(App.state.room) || byId(shownId) || byId((data.selected || {}).id);
    if (target) shownId = idOf(target);
    show(target || null);
  });
})();
