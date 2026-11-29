// Phone layout helpers (css/mobile.css does the styling; nothing here changes the desktop layout):
// a top bar and a bottom tab bar instead of the sidebar, and the room panel as a bottom sheet opened by tapping a room.
(function () {
  const page = document.body.dataset.page;
  const narrow = window.matchMedia('(max-width: 767px)');

  // Someone arriving on a phone (QR code, shared link) starts on the room list, not the 24-hour timeline.
  if (page === 'timeline' && narrow.matches && !document.referrer.startsWith(location.origin)) {
    location.replace('list.html' + location.search);
    return;
  }

  const shell = document.querySelector('body > div');
  const content = shell && shell.querySelector(':scope > div, :scope > main');
  if (!content) return;

  const top = document.createElement('div');
  top.className = 'm-only m-topbar';
  top.innerHTML = '<div><small>Uni Klagenfurt</small><b>Smart Campus Rooms</b></div>';
  content.prepend(top);

  const tabs = [
    ['list.html', 'lucide:door-open', 'Rooms', ['list', 'map', 'timeline', 'booking']],
    ['my-bookings.html', 'lucide:calendar-clock', 'My bookings', ['my-bookings']],
  ];
  const bar = document.createElement('nav');
  bar.className = 'm-only m-tabbar';
  bar.setAttribute('aria-label', 'Main');
  for (const [href, icon, label, pages] of tabs) {
    const a = document.createElement('a');
    a.href = href;
    if (pages.includes(page)) { a.className = 'is-active'; a.setAttribute('aria-current', 'page'); }
    a.innerHTML = `<iconify-icon icon="${icon}" aria-hidden="true"></iconify-icon>`;
    a.append(label);
    bar.append(a);
  }
  document.body.append(bar);

  // Room panel (Timeline, Map, List) -> bottom sheet.
  const panel = document.querySelector('.main-workspace > .w-96:not(#mb-panel)');
  if (!panel || !narrow.matches) return;
  // The page column is its own layer (view-transition-name), so a sheet inside it would sit under the backdrop
  // and the tab bar whatever its z-index: on phones the panel moves to the end of <body>.
  document.body.append(panel);
  panel.classList.add('m-sheet');
  const handle = document.createElement('button');
  handle.type = 'button';
  handle.className = 'm-only m-sheet-handle';
  handle.setAttribute('aria-label', 'Close room details');
  handle.innerHTML = '<span></span>';
  panel.prepend(handle);
  const backdrop = document.createElement('div');
  backdrop.className = 'm-only m-sheet-backdrop';
  document.body.append(backdrop);

  const close = () => document.body.classList.remove('m-sheet-open');
  handle.addEventListener('click', close);
  backdrop.addEventListener('click', close);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  // select.js picks the room on the same click; here we only show the sheet (links and buttons in a row keep their own job)
  document.addEventListener('click', e => {
    if (!narrow.matches || e.target.closest('a, button, .m-sheet')) return;
    if (e.target.closest('[data-room]')) document.body.classList.add('m-sheet-open');
  });
})();
