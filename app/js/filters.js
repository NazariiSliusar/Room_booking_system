// Top-bar filters: building, floor, capacity, date.
// The state lives in the URL (?building=&floor=&capacity=&date=) so it survives reloads and switching Map / List / Timeline.
// Building, floor and date are sent to the backend with the page request; capacity also hides rooms on the page.
(function () {
  const App = (window.App = window.App || {});
  App.afterRender = App.afterRender || [];
  const cfg = window.APP_CONFIG;

  const isoDate = d => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
  const today = () => isoDate(new Date());
  const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoDate(d); };

  const url = new URLSearchParams(location.search);
  App.state = {
    building: url.get('building') || null,
    floor: url.get('floor') || null,
    capacity: Number(url.get('capacity')) || 0,
    date: /^\d{4}-\d{2}-\d{2}$/.test(url.get('date') || '') ? url.get('date') : today(),
    room: url.get('room') || null, // selected room, set by select.js
  };

  const $ = id => document.getElementById(id);
  const els = { building: $('filter-building'), floor: $('filter-floor'), capacity: $('filter-capacity'), prev: $('filter-date-prev'), next: $('filter-date-next'), today: $('filter-date-today') };
  if (!els.building) return; // page without a filter bar

  function query() {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(App.state)) if (v !== null && v !== '' && !(k === 'capacity' && !v)) q.set(k, v);
    return q.toString();
  }

  function update(patch) {
    Object.assign(App.state, patch);
    history.replaceState(null, '', `${location.pathname}?${query()}`);
    App.load();
  }

  // --- controls -> state
  els.building.addEventListener('change', () => {
    const b = (App.data?.filters?.buildings || []).find(x => String(x.id) === els.building.value);
    update({ building: els.building.value, floor: b && b.floors.length ? String(b.floors[0]) : null });
  });
  els.floor.addEventListener('click', e => {
    const btn = e.target.closest('button[data-floor]');
    if (btn) update({ floor: btn.dataset.floor });
  });
  els.capacity.addEventListener('change', () => update({ capacity: Number(els.capacity.value) || 0 }));
  els.prev.addEventListener('click', () => update({ date: addDays(App.state.date, -1) }));
  els.next.addEventListener('click', () => update({ date: addDays(App.state.date, 1) }));
  els.today.addEventListener('click', () => update({ date: today() }));

  // Capacity options come from config; they do not depend on the data.
  els.capacity.innerHTML = cfg.capacityOptions.map(n => `<option value="${n}">${n ? `${n}+ seats` : 'Any capacity'}</option>`).join('');

  // --- state + data -> controls and page
  const FLOOR_ON = 'px-3 py-1 text-sm font-medium bg-surface text-primary rounded shadow-sm border border-border/50';
  const FLOOR_OFF = 'px-3 py-1 text-sm font-medium text-text-secondary rounded hover:text-text';

  const built = new WeakMap();
  const setHtml = (el, html) => { if (built.get(el) !== html) { el.innerHTML = html; built.set(el, html); } };

  function syncControls(data) {
    const f = (data && data.filters) || {};
    const buildings = f.buildings || [];
    if (!App.state.building && f.defaultBuilding != null) App.state.building = String(f.defaultBuilding);
    if (!App.state.floor && f.defaultFloor != null) App.state.floor = String(f.defaultFloor);

    // Rebuild only when something changed: the data reloads every 5 s, and rebuilding closes an open list
    // and drops the keyboard focus.
    setHtml(els.building, buildings.map(b => `<option value="${b.id}">${b.name}</option>`).join(''));
    els.building.value = App.state.building || '';

    const current = buildings.find(b => String(b.id) === App.state.building);
    const floors = current ? current.floors : [];
    setHtml(els.floor, floors.map(n => {
      const on = String(n) === App.state.floor;
      return `<button type="button" data-floor="${n}" aria-pressed="${on}" class="${on ? FLOOR_ON : FLOOR_OFF}">F${n}</button>`;
    }).join(''));

    els.capacity.value = String(App.state.capacity);
    els.today.textContent = App.state.date === today() ? 'Today'
      : new Date(App.state.date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

    syncLinks();
  }

  // keep the filters (and selected room) when switching views
  function syncLinks() {
    const q = query();
    for (const a of document.querySelectorAll('#view-map, #view-list, #view-timeline, #nav-timeline')) {
      const href = a.getAttribute('href');
      if (href && href !== '#') a.setAttribute('href', href.split('?')[0] + (q ? `?${q}` : ''));
    }
  }
  App.syncLinks = syncLinks;

  function applyCapacity(data) {
    const min = App.state.capacity;
    const rooms = [...document.querySelectorAll('[data-room]')];
    let shown = 0;
    for (const el of rooms) {
      const room = App.get(data, el.dataset.room) || {};
      let seats = parseFloat(room.capacity ?? room.seats);
      if (cfg.useStubs) seats = Math.abs(seats); // stubs store seat counts as negative numbers
      const hide = min > 0 && !Number.isNaN(seats) && seats < min;
      if (el instanceof SVGElement) { el.style.opacity = hide ? '0.2' : ''; el.setAttribute('aria-hidden', String(hide)); }
      else el.style.display = hide ? 'none' : ''; // inline style: the hidden attribute loses to Tailwind's .flex
      if (!hide) shown++;
      el.dataset.capacityHidden = hide ? '1' : '';
    }
    // the selected room no longer matches the filter: select the first room that does
    const selected = App.state.room && rooms.find(el => (App.get(data, el.dataset.room) || {}).id === App.state.room);
    if (selected && selected.dataset.capacityHidden && App.select) {
      const first = rooms.find(el => !el.dataset.capacityHidden);
      if (first) App.select(first);
    }

    let empty = $('filter-empty');
    if (rooms.length && !(rooms[0] instanceof SVGElement)) {
      if (!empty) {
        empty = document.createElement('p');
        empty.id = 'filter-empty';
        empty.className = 'p-6 text-sm text-text-secondary';
        const box = rooms[0].closest('table') || rooms[0].parentElement;
        box.after(empty);
      }
      empty.style.display = shown > 0 ? 'none' : '';
      empty.textContent = `No rooms with ${min}+ seats on this floor. Choose a smaller size or another floor.`;
    }
  }

  App.afterRender.push(syncControls, applyCapacity);
})();
