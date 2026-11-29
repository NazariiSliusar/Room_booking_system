// Live mode only (stubs have no times, so the designed markup stays as it is):
// 1. status colours and icons from the data (timeline rows, list badges and "Book" buttons, map rooms),
// 2. timeline blocks at their real times, gaps that are too short hatched, "now" line and past shading,
// 3. "Releases in m:ss" counting down every second, and the progress bar in the panel.
(function () {
  const App = (window.App = window.App || {});
  App.afterRender = App.afterRender || [];
  if (window.APP_CONFIG.useStubs) return;

  const page = document.body.dataset.page;
  const DAY_START = 0, DAY_END = 24 * 60;                  // timelines show the whole day, 00:00–24:00 (bookable any time)
  const ICON = { free: 'lucide:check-circle', reserved: 'lucide:calendar-clock', occupied: 'lucide:users', ghost: 'lucide:hourglass', offline: 'lucide:wifi-off' };
  const MAP_ICON = { free: 'i-check', reserved: 'i-clock', occupied: 'i-users', ghost: 'i-hourglass', offline: 'i-wifi-off' };
  const ROW_TEXT = { free: 'text-status-free', reserved: 'text-status-reserved', occupied: 'text-status-occupied', ghost: 'text-[#8A6400]', offline: 'text-text-secondary' };
  const LIST_BADGE = {
    free: 'bg-status-free/15 text-[#157A45] border-status-free/40',
    reserved: 'bg-status-reserved/15 text-[#553C9E] border-status-reserved/40',
    occupied: 'bg-status-occupied/15 text-[#B53535] border-status-occupied/40',
    ghost: 'bg-status-ghost/20 text-[#8A6400] border-status-ghost border-dashed',
    offline: 'bg-[#EEF1F5] text-text-secondary border-[#8A94A3] border-dashed',
  };

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const icon = name => { const i = document.createElement('iconify-icon'); i.setAttribute('icon', name); return i; };
  const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  const toMin = t => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };

  // ---------------------------------------------------------------- 1. status colours and icons
  function paintStatus(data) {
    for (const row of document.querySelectorAll('[data-room]')) {
      const r = App.get(data, row.dataset.room);
      if (!r || !r.status) continue;
      const st = r.status;
      if (row instanceof SVGElement) {                     // map room
        const rect = row.querySelector('rect');
        if (rect) rect.setAttribute('class', `r-${st}`);
        const meta = row.querySelector('.r-meta');
        if (meta) meta.setAttribute('class', `r-meta s-${st}`);
        const use = row.querySelector('use');
        if (use) use.setAttribute('href', `#${MAP_ICON[st]}`);
        continue;
      }
      const label = row.querySelector('[data-field$=".statusLabel"]');
      const badge = label && label.parentElement;
      if (badge) {
        badge.className = row.tagName === 'TR'
          ? `inline-flex items-center gap-1.5 border px-2.5 py-1 rounded-md text-sm font-semibold ${LIST_BADGE[st]}`
          : `flex items-center gap-1.5 font-medium tabular-nums text-xs ${ROW_TEXT[st]}`;
        const i = badge.querySelector('iconify-icon');
        if (i) i.setAttribute('icon', ICON[st]);
      }
      if (row.tagName === 'TR' && badge) paintListRow(row, r, badge.closest('td'));
    }
  }

  function paintListRow(tr, r, cell) {
    // "Releases in" only for ghost rooms (added if the row did not have it), the "Device offline" note only for offline
    let releases = cell.querySelector('[data-field$=".releasesIn"]');
    if (!releases && r.status === 'ghost') {
      const note = el('div', 'text-xs mt-1 text-[#8A6400] font-semibold tabular-nums', 'Releases in ');
      releases = el('span', null, r.releasesIn || '');
      releases.dataset.field = `${tr.dataset.room}.releasesIn`;
      note.append(releases);
      cell.append(note);
    }
    for (const note of cell.querySelectorAll(':scope > div')) {
      const isReleases = note.querySelector('[data-field$=".releasesIn"]');
      note.style.display = (isReleases ? r.status === 'ghost' : r.status === 'offline') ? '' : 'none';
    }
    // per-row "Book": same rule as the panel button (select.js)
    const block = App.bookingBlock ? App.bookingBlock(r) : null;
    const action = tr.lastElementChild;
    if (block) {
      const b = el('button', 'inline-flex items-center gap-1.5 bg-bg text-text-secondary text-sm font-semibold px-3 py-1.5 rounded-md border border-border cursor-not-allowed');
      b.disabled = true;
      b.title = block;
      b.append(icon('lucide:calendar-plus'), document.createTextNode('Book'));
      action.replaceChildren(b);
    } else {
      const a = el('a', 'inline-flex items-center gap-1.5 bg-primary text-white text-sm font-semibold px-3 py-1.5 rounded-md hover:bg-primary-dark');
      a.href = `booking.html?room=${encodeURIComponent(r.room ?? r.id)}`;
      a.append(icon('lucide:calendar-plus'), document.createTextNode('Book'));
      action.replaceChildren(a);
    }
  }

  // ---------------------------------------------------------------- 2. timeline blocks at real times
  // pos(min) -> CSS position; works in px (main timeline) or % (booking page preview)
  function placeBookings(container, bookings, r, roomPath, day, pos, make) {
    bookings.forEach((b, i) => {
      const s = clamp(b.startMin, DAY_START, DAY_END), e = clamp(b.endMin, DAY_START, DAY_END);
      if (e > s) {
        const node = make(b, r, roomPath);
        node.style.left = pos(s);
        node.style.width = pos(e, s);
        container.append(node);
      }
      const next = bookings[i + 1];
      const gap = next ? next.startMin - b.endMin : 0;
      if (gap > 0 && gap < day.minGapMin && b.endMin >= DAY_START && next.startMin <= DAY_END) {
        const h = el('div', page === 'booking'
          ? 'absolute inset-y-0 hatch-pattern border-x border-[#8A94A3] cursor-not-allowed'
          : 'tl-block tl-hatch');
        h.dataset.live = '';
        h.title = `Not available: would leave a ${gap}-min gap (min. ${day.minGapMin} min)`;
        h.style.left = pos(b.endMin);
        h.style.width = pos(next.startMin, b.endMin);
        container.append(h);
      }
    });
  }

  function mainBlock(b, r, roomPath) {
    const kind = b.current ? ({ occupied: 'occupied', ghost: 'ghost' }[r.status] || 'reserved') : 'reserved';
    const d = el('div', `tl-block tl-${kind}`);
    d.dataset.live = '';
    d.title = b.title;
    if (kind === 'ghost') {
      d.classList.add('flex-col', '!items-start', 'justify-center', '!gap-0');
      const top = el('span', 'flex items-center gap-1.5');
      top.append(icon('lucide:hourglass'), el('span', null, `${b.title} (empty)`));
      const bottom = el('span', 'text-[11px] font-bold tabular-nums', 'Releases in ');
      const t = el('span', null, r.releasesIn || '');
      t.dataset.field = `${roomPath}.releasesIn`;
      bottom.append(t);
      d.append(top, bottom);
    } else {
      d.append(icon(kind === 'occupied' ? 'lucide:users' : 'lucide:calendar'),
               el('span', null, kind === 'occupied' ? `${b.title}, ${r.people} people` : b.title));
    }
    return d;
  }

  function previewBlock(b) {
    const d = el('div', 'absolute inset-y-2 bg-status-reserved rounded-sm px-2 flex items-center shadow-sm');
    d.dataset.live = '';
    d.title = b.title;
    d.append(el('span', 'text-[12px] text-white font-bold truncate', b.title));
    return d;
  }

  function nowLine(day, pos) {
    const label = document.querySelector('[data-field="now.time"]');
    const line = label && label.parentElement && label.parentElement.parentElement;
    if (!line) return;
    const visible = day.nowMin != null && day.nowMin >= DAY_START && day.nowMin <= DAY_END;
    line.style.display = visible ? '' : 'none';
    if (visible) line.style.left = pos(day.nowMin);
    clipNowLine();
  }
  // The line sits above the sticky room-name column (its label must stay above the hour header),
  // so hide it while the timeline is scrolled past it, instead of drawing it over the room names.
  function clipNowLine() {
    const label = document.querySelector('[data-field="now.time"]');
    const line = label && label.parentElement && label.parentElement.parentElement;
    const sc = document.getElementById('tl-scroll');
    if (line && sc) line.style.visibility = parseFloat(line.style.left) < sc.scrollLeft + nameColumn() ? 'hidden' : '';
  }
  // width of the sticky room-name column: 256 px on desktop, narrower on phones (css/mobile.css)
  const nameColumn = () => { const c = document.querySelector('#tl-scroll [data-room] > div:first-child'); return c ? c.offsetWidth : 256; };
  const scrollBox = document.getElementById('tl-scroll');
  if (scrollBox) scrollBox.addEventListener('scroll', clipNowLine, { passive: true });

  // Timeline rows: one per room of the chosen floor, made from the first designed row.
  // Rebuilt only when the list of rooms changes, so the 5-second refresh does not redraw them.
  const firstRow = page === 'timeline' ? document.querySelector('[data-room="rooms.0"]') : null;
  const rowsBox = firstRow && firstRow.parentElement;
  const rowTemplate = firstRow && firstRow.cloneNode(true);
  let rowsKey = null;
  function buildRows(data) {
    if (!rowsBox || !Array.isArray(data.rooms)) return;
    const key = data.rooms.map(r => r && r.id).join('|');
    if (key === rowsKey) return;
    rowsKey = key;
    rowsBox.replaceChildren(...data.rooms.map((r, i) => {
      const row = rowTemplate.cloneNode(true);
      row.dataset.room = `rooms.${i}`;
      row.classList.remove('is-selected');
      for (const f of row.querySelectorAll('[data-field]')) f.dataset.field = f.dataset.field.replace(/^rooms\.\d+\./, `rooms.${i}.`);
      for (const b of row.querySelectorAll('.tl-block')) b.remove();
      return row;
    }));
    if (!data.rooms.length) rowsBox.append(el('p', 'p-6 text-sm text-text-secondary', 'No rooms on this floor yet. Choose another floor.'));
  }
  App.beforeRender = App.beforeRender || [];
  App.beforeRender.push(buildRows);

  let scrolled = false;
  function paintTimeline(data) {
    const day = data.day;
    if (!day) return;
    const PX = 2;                                          // main timeline: 120 px per hour
    const px = (m, from) => from == null ? `${(m - DAY_START) * PX}px` : `${(m - from) * PX}px`;
    for (const row of document.querySelectorAll('[data-room]')) {
      const track = row.querySelector('.tl-track');
      const r = App.get(data, row.dataset.room);
      if (!track || !r || !r.bookings) continue;
      for (const b of track.querySelectorAll('.tl-block')) b.remove();
      const past = track.querySelector('.tl-past');
      if (past) past.style.width = day.nowMin == null ? '0px' : `${(clamp(day.nowMin, DAY_START, DAY_END) - DAY_START) * PX}px`;
      placeBookings(track, r.bookings, r, row.dataset.room, day, px, mainBlock);
    }
    nowLine(day, m => `${nameColumn() + (m - DAY_START) * PX}px`);
    const sc = document.getElementById('tl-scroll');
    // open at "now" today, at 08:00 on other days (the day is 24 h wide, so it scrolls)
    if (sc && !scrolled) { sc.scrollLeft = Math.max(0, ((day.nowMin != null ? day.nowMin : 8 * 60 + 400 / PX) - DAY_START) * PX - 400); scrolled = true; }
  }

  // A mouse wheel only scrolls up/down: let mouse users drag the timeline sideways (touchpads already can).
  const tlScroll = page === 'timeline' ? document.getElementById('tl-scroll') : null;
  if (tlScroll) {
    let drag = null;
    tlScroll.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button === 0) drag = { x: e.clientX, y: e.clientY, left: tlScroll.scrollLeft, top: tlScroll.scrollTop, moved: false };
    });
    window.addEventListener('pointermove', e => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 6) return; // still a click on a room
      drag.moved = true;
      document.body.style.userSelect = 'none';
      tlScroll.style.cursor = 'grabbing';
      tlScroll.scrollLeft = drag.left - dx;
      tlScroll.scrollTop = drag.top - dy;
    });
    window.addEventListener('pointerup', () => {
      if (drag && drag.moved) {
        document.body.style.userSelect = tlScroll.style.cursor = '';
        const eat = ev => { ev.stopPropagation(); ev.preventDefault(); }; // the drag must not also select a room
        window.addEventListener('click', eat, true);
        setTimeout(() => window.removeEventListener('click', eat, true), 0);
      }
      drag = null;
    });
  }

  // booking page preview: same idea in % of 08:00–20:00, plus "Your booking" following the chosen time
  const pct = (m, from) => from == null ? `${(m - DAY_START) / (DAY_END - DAY_START) * 100}%` : `${(m - from) / (DAY_END - DAY_START) * 100}%`;
  function placeSelection() {
    const box = document.querySelector('.timeline-bg .border-primary');
    const start = document.getElementById('booking-start'), end = document.getElementById('booking-end');
    if (!box || !start || !end || !start.value || !end.value) return;
    const s = clamp(toMin(start.value), DAY_START, DAY_END), e = clamp(toMin(end.value), DAY_START, DAY_END);
    box.style.left = pct(s);
    box.style.width = pct(e, s);
    box.style.backgroundColor = '#C9D9F0'; // filled, and solid: covers a booked block under it instead of mixing with it
  }
  function paintPreview(data) {
    const box = document.querySelector('.timeline-bg');
    if (!box || !data.day || !data.timeline) return;
    for (const n of box.querySelectorAll('.bg-status-reserved, .hatch-pattern')) n.remove();
    const past = box.firstElementChild;
    if (past) past.style.width = data.day.nowMin == null ? '0%' : pct(clamp(data.day.nowMin, DAY_START, DAY_END));
    placeBookings(box, data.timeline.bookings || [], data.room || {}, 'room', data.day, pct, previewBlock);
    nowLine(data.day, pct);
    placeSelection();
  }
  for (const id of ['booking-start', 'booking-end']) {
    const s = document.getElementById(id);
    if (s) s.addEventListener('change', () => setTimeout(placeSelection)); // after booking.js refilled the end times
  }

  // ---------------------------------------------------------------- 3. ticking countdown
  function tick() {
    if (!App.data) return;
    const now = Date.now();
    for (const e of document.querySelectorAll('[data-field$="releasesIn"]')) {
      const until = App.get(App.data, e.dataset.field.replace(/releasesIn$/, 'releasesAt'));
      if (typeof until === 'number') e.textContent = mmss(Math.max(0, (until - now) / 1000));
    }
    const sel = App.data.selected;
    if (sel && typeof sel.releasesAt === 'number' && sel.releaseTotalSec > 0) {
      const left = Math.max(0, (sel.releasesAt - now) / 1000);
      for (const bar of document.querySelectorAll('.bg-amber-50 .h-1\\.5 > div')) {
        bar.style.width = `${clamp(100 * (1 - left / sel.releaseTotalSec), 0, 100)}%`;
      }
    }
  }
  setInterval(tick, 1000);

  // ---------------------------------------------------------------- 4. noise meter (1-5) in the room panel (styles: css/room-panel.css)
  // colour per step: 1 silent .. 5 too loud
  const NOISE_COLOR = { 1: '#2E9E5B', 2: '#7CB342', 3: '#E0A800', 4: '#F07B2B', 5: '#E04848' };

  function paintNoise(data) {
    const panel = document.getElementById('panel-noise');
    if (!panel) return;
    const sel = data.selected;
    const scale = sel && Number(sel.noiseScale);
    const ok = scale >= 1 && scale <= 5;
    panel.style.display = ok ? '' : 'none';             // no microphone data for this room: hide
    if (!ok) return;
    const color = NOISE_COLOR[scale];
    panel.style.setProperty('--noise', color);
    panel.style.backgroundColor = `color-mix(in srgb, ${color} 6%, white)`;
    panel.dataset.scale = String(scale);
    panel.querySelectorAll('.noise-bars i').forEach((bar, i) => bar.classList.toggle('on', i < scale));
    panel.setAttribute('aria-label', `Noise ${scale} of 5, ${sel.noiseLabel || ''}`);
  }

  function paintCamera(data) {
    const pill = document.getElementById('panel-camera');
    if (!pill) return;
    const cam = data.selected && data.selected.camera;
    pill.style.display = cam ? '' : 'none';               // board doesn't report it: hide
    pill.classList.toggle('active', cam === 'active');
  }

  App.paintNoise = d => { paintNoise(d); paintCamera(d); };   // select.js repaints it when another room is clicked

  App.afterRender.push(data => {
    paintStatus(data);
    paintNoise(data);
    paintCamera(data);
    if (page === 'timeline') paintTimeline(data);
    if (page === 'booking') paintPreview(data);
    tick();
  });
})();
