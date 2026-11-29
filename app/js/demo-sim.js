// Demo simulator: when no board is sending (all rooms "offline"), this browser tab plays the boards for the demo.
// Every 5 s it sends one message per room to rpc/ingest_board, the same call a real board makes, with people
// arriving and leaving, a noise level that follows the people, and the camera asleep in empty rooms.
//
// Hidden switch (no button on the page):
//   - triple-click the "Smart Campus Room Assistant" title in the sidebar, or press Ctrl+Shift+S (Cmd+Shift+S on Mac),
//   - or open any page with ?sim=on  (?sim=off stops it).
// It stays on while you move between pages (remembered in this browser) and only runs while a page is open.
// ?simskip=Z-3-03 (comma list of board keys) leaves rooms with a real board alone.
// Rooms with a booking running now always get at least one person, so the demo never releases a real booking.
(function () {
  const cfg = window.APP_CONFIG || {};
  if (cfg.useStubs || !cfg.supabaseUrl || !cfg.supabaseAnonKey) return;

  const KEY = 'demoSim', SKIP = 'demoSimSkip', PERIOD = 5000;
  const store = {
    get: k => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* blocked */ } },
  };
  const q = new URLSearchParams(location.search);
  if (q.get('sim') === 'on') store.set(KEY, '1');
  if (q.get('sim') === 'off') store.set(KEY, null);
  if (q.has('simskip')) store.set(SKIP, q.get('simskip') || null);
  if (q.has('sim') || q.has('simskip')) {   // take the switch out of the address, so a reload or a link can't turn it back on
    q.delete('sim'); q.delete('simskip');
    const rest_ = q.toString();
    history.replaceState(null, '', location.pathname + (rest_ ? `?${rest_}` : '') + location.hash);
  }

  const rest = async (path, body) => {
    const res = await fetch(`${cfg.supabaseUrl}/rest/v1/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { apikey: cfg.supabaseAnonKey, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.status === 204 ? null : res.json();
  };

  // a tiny dot so the presenter can see the simulation is on (top-right corner, nearly invisible)
  const dot = document.createElement('div');
  dot.title = 'Demo simulation on (Ctrl/Cmd+Shift+S to stop)';
  dot.style.cssText = 'position:fixed;top:4px;right:4px;width:6px;height:6px;border-radius:50%;background:#2E9E5B;opacity:.55;z-index:9999;display:none;pointer-events:none';
  document.addEventListener('DOMContentLoaded', () => document.body.append(dot));
  if (document.body) document.body.append(dot);

  const rooms = new Map();   // board_key -> simulated state
  let timer = null, starting = false, started = Date.now();
  const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

  async function loadRooms() {
    const list = await rest('rooms?select=id,board_key,capacity,bookable&board_key=not.is.null');
    const skip = new Set((store.get(SKIP) || '').split(',').map(s => s.trim()).filter(Boolean));
    for (const r of list) {
      if (skip.has(r.board_key) || rooms.has(r.board_key)) continue;
      const cap = Math.max(1, r.capacity || 4);
      const people = Math.random() < 0.45 ? rnd(1, Math.max(1, Math.round(cap * 0.7))) : 0;
      rooms.set(r.board_key, { id: r.id, cap, people, emptySince: people ? null : Date.now() - rnd(0, 20) * 60e3 });
    }
  }

  function noise(people, cap) {
    if (!people) return { scale: 1, level: 'empty', db: rnd(32, 38), voice: false };
    const load = people / cap, scale = Math.min(5, Math.max(2, Math.round(1 + load * 3 + Math.random() * 1.2)));
    return { scale, level: scale >= 5 ? 'too_loud' : scale >= 4 ? 'noisy' : 'quiet', db: 38 + scale * 6 + rnd(0, 4), voice: scale >= 3 && Math.random() < 0.6 };
  }

  async function tick() {
    if (store.get(KEY) !== '1') { stop(); return; }   // switched off here or in another tab
    let running = new Set();
    try {   // rooms with a booking running now: keep someone there, so the demo never releases a real booking
      const st = await rest('v_room_status?select=room_id,current_booking_id&current_booking_id=not.is.null');
      running = new Set(st.map(s => s.room_id));
    } catch { /* keep going without it */ }
    const calls = [];
    for (const [key, s] of rooms) {
      // people come and go: small steps, sometimes the room empties or a group arrives
      const r = Math.random();
      if (s.people === 0 && r < 0.12) s.people = rnd(1, Math.min(4, s.cap));
      else if (s.people > 0 && r < 0.06) s.people = 0;
      else if (s.people > 0 && r < 0.35) s.people = Math.min(s.cap, Math.max(1, s.people + (Math.random() < 0.5 ? -1 : 1)));
      if (running.has(s.id) && s.people === 0) s.people = rnd(1, Math.min(3, s.cap));
      if (s.people === 0 && s.emptySince == null) s.emptySince = Date.now();
      if (s.people > 0) s.emptySince = null;
      const n = noise(s.people, s.cap);
      calls.push(rest('rpc/ingest_board', {
        room: key, people_count: s.people, occupied: s.people > 0,
        empty_for_s: s.emptySince == null ? 0 : Math.round((Date.now() - s.emptySince) / 1000),
        sensor: 'ok', uptime_s: Math.round((Date.now() - started) / 1000) + 600,
        noise_db: n.db, voice: n.voice, noise_level: n.level, noise_scale: n.scale,
        camera: s.people > 0 ? 'active' : 'asleep',
      }).catch(err => console.warn('Demo simulation:', key, err.message)));
    }
    await Promise.all(calls);
  }

  async function start() {
    if (timer || starting) return;
    starting = true;
    dot.style.display = '';
    try { await loadRooms(); } catch (err) { console.warn('Demo simulation: rooms not loaded', err.message); }
    starting = false;
    if (store.get(KEY) !== '1') { dot.style.display = 'none'; return; }   // switched off while loading
    await tick();
    clearInterval(timer);
    timer = setInterval(tick, PERIOD);
    if (window.App && window.App.load) setTimeout(() => window.App.load(), 800);   // show the rooms online right away
  }
  function stop() {
    clearInterval(timer); timer = null;
    dot.style.display = 'none';
  }
  function toggle() {
    if (timer || starting) { store.set(KEY, null); stop(); } else { store.set(KEY, '1'); start(); }
  }
  // the other tabs of this site follow the switch right away
  addEventListener('storage', e => { if (e.key === KEY) { if (e.newValue === '1') start(); else stop(); } });

  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'S' || e.key === 's')) { e.preventDefault(); toggle(); }
  });
  document.addEventListener('click', e => {
    const h = e.detail === 3 && e.target.closest && e.target.closest('h1');
    if (h && /Smart Campus/.test(h.textContent)) { toggle(); const sel = window.getSelection(); if (sel) sel.removeAllRanges(); }   // the sidebar title
  });

  if (store.get(KEY)) start();
})();
