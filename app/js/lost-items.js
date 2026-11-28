// Lost & found (the brief's third problem: lost items).
// - Room panel (Timeline, Map, List): "Lost & found" card with the open items of the selected room,
//   "Report" (found / lost + short description) and "Returned" per item.
// - Map: a red ring on rooms that have open items; List: a small "lost & found" chip.
// Data: table lost_items (read with the anon key), writes via rpc report_lost_item / resolve_lost_item
// (migration 20261128001200_lost_items.sql). Self-contained: only needs App (bind.js) and APP_CONFIG.
(function () {
  const App = (window.App = window.App || {});
  App.afterRender = App.afterRender || [];
  const cfg = window.APP_CONFIG || {};
  if (cfg.useStubs) return;

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const icon = name => { const i = document.createElement('iconify-icon'); i.setAttribute('icon', name); return i; };
  const SVG = 'http://www.w3.org/2000/svg';

  async function rest(path, body) {
    const res = await fetch(`${cfg.supabaseUrl}/rest/v1/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { apikey: cfg.supabaseAnonKey, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try { msg = (await res.json()).message || msg; } catch (_) { /* keep the status */ }
      throw new Error(msg);
    }
    return res.status === 204 ? null : res.json();
  }

  const ago = iso => {
    const m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000));
    if (m < 1) return 'just now';
    if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60);
    return h < 24 ? `${h} h ago` : new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  };

  // ------------------------------------------------------------ styles
  const css = document.createElement('style');
  css.textContent = `
    .lost-ring { fill: white; stroke: #E04848; stroke-width: 3; }
    .lost-ring-pulse { fill: none; stroke: #E04848; stroke-width: 2; transform-box: fill-box; transform-origin: center; animation: lost-pulse 2s ease-out infinite; }
    @keyframes lost-pulse { from { opacity: .7; transform: scale(1); } to { opacity: 0; transform: scale(2.2); } }
    @media (prefers-reduced-motion: reduce) { .lost-ring-pulse { animation: none; opacity: 0; } }
    #lost-dialog::backdrop { background: rgba(0,0,0,.4); }`;
  document.head.append(css);

  // ------------------------------------------------------------ room panel card
  const noise = document.getElementById('panel-noise');
  let card = null, list = null, countChip = null;
  if (noise) {
    card = el('div', 'mt-4 rounded-lg border border-border bg-white p-4');
    card.id = 'panel-lost';
    const head = el('div', 'flex items-center justify-between gap-2');
    const title = el('p', 'text-[11px] font-semibold uppercase tracking-wider text-text-secondary flex items-center gap-1.5');
    title.append(icon('lucide:package-search'), document.createTextNode('Lost & found'));
    countChip = el('span', 'ml-1 rounded-full bg-[#E04848] text-white text-[10px] font-bold px-1.5 py-0.5');
    title.append(countChip);
    const report = el('button', 'inline-flex items-center gap-1 text-xs font-semibold text-primary border border-primary/30 rounded-md px-2.5 py-1 hover:bg-primary-tint/40');
    report.type = 'button';
    report.append(icon('lucide:plus'), document.createTextNode('Report'));
    report.addEventListener('click', openDialog);
    head.append(title, report);
    list = el('ul', 'mt-3 space-y-2');
    card.append(head, list);
    noise.after(card);
  }

  // ------------------------------------------------------------ report dialog
  const dialog = el('dialog', 'rounded-lg p-0 shadow-xl w-[28rem] max-w-[calc(100vw-2rem)]');
  dialog.id = 'lost-dialog';
  dialog.innerHTML = `
    <form method="dialog" class="p-6">
      <h3 class="text-lg font-semibold">Lost &amp; found · <span id="lost-room"></span></h3>
      <fieldset class="mt-4 flex gap-2">
        <label class="flex-1 flex items-center gap-2 border border-border rounded-md px-3 py-2 cursor-pointer has-[:checked]:border-primary has-[:checked]:bg-primary-tint/40">
          <input type="radio" name="lost-kind" value="found" checked class="accent-primary"> <span class="text-sm font-semibold">I found something</span>
        </label>
        <label class="flex-1 flex items-center gap-2 border border-border rounded-md px-3 py-2 cursor-pointer has-[:checked]:border-primary has-[:checked]:bg-primary-tint/40">
          <input type="radio" name="lost-kind" value="lost" class="accent-primary"> <span class="text-sm font-semibold">I lost something</span>
        </label>
      </fieldset>
      <label for="lost-desc" class="block mt-4 text-xs font-bold text-text-secondary uppercase tracking-wider">What is it?</label>
      <input id="lost-desc" type="text" maxlength="120" required autocomplete="off" placeholder="Black umbrella, blue water bottle, USB-C charger…"
        class="mt-1 w-full text-sm border border-border rounded-md px-3 py-2 focus:outline-none focus:border-primary">
      <p class="mt-1 text-[11px] text-text-secondary">Describe the item only. No names or personal data.</p>
      <p id="lost-error" class="mt-2 text-sm text-status-occupied" style="display:none"></p>
      <div class="mt-5 flex justify-end gap-2">
        <button value="cancel" formnovalidate class="text-sm font-medium px-4 py-2 rounded-md border border-border hover:bg-bg">Cancel</button>
        <button id="lost-submit" value="ok" class="text-sm font-semibold px-4 py-2 rounded-md bg-primary text-white hover:bg-primary-dark">Report</button>
      </div>
    </form>`;
  document.body.append(dialog);
  const desc = dialog.querySelector('#lost-desc'), err = dialog.querySelector('#lost-error');

  function selectedRoom() {
    const s = App.data && App.data.selected;
    return s && s.id && s.id !== '-' ? s.id : null;
  }
  function openDialog() {
    const room = selectedRoom();
    if (!room) return;
    dialog.querySelector('#lost-room').textContent = room;
    desc.value = '';
    err.style.display = 'none';
    dialog.showModal();
    desc.focus();
  }
  dialog.querySelector('form').addEventListener('submit', async e => {
    if (e.submitter && e.submitter.value === 'cancel') return;
    e.preventDefault();
    const room = selectedRoom();
    const kind = dialog.querySelector('input[name="lost-kind"]:checked').value;
    const submit = dialog.querySelector('#lost-submit');
    submit.disabled = true;
    try {
      await rest('rpc/report_lost_item', { room_id: room, kind, description: desc.value, user_id: cfg.demoUserId || null });
      dialog.close();
      await refresh();
    } catch (ex) {
      err.textContent = ex.message;
      err.style.display = '';
    } finally {
      submit.disabled = false;
    }
  });

  // ------------------------------------------------------------ data + painting
  let items = [];
  async function refresh() {
    try {
      items = await rest('lost_items?select=id,room_id,kind,description,created_at&status=eq.open&order=created_at.desc');
    } catch (ex) {
      console.error('Lost & found:', ex);         // table missing / offline: the page keeps working
      items = [];
    }
    paint();
  }

  function paintPanel() {
    if (!card) return;
    const room = selectedRoom();
    card.style.display = room ? '' : 'none';
    if (!room) return;
    const mine = items.filter(i => i.room_id === room);
    countChip.textContent = mine.length;
    countChip.style.display = mine.length ? '' : 'none';
    list.replaceChildren();
    if (!mine.length) {
      list.append(el('li', 'text-xs text-text-secondary', 'Nothing reported in this room.'));
      return;
    }
    for (const it of mine) {
      const li = el('li', 'flex items-start gap-2');
      const badge = el('span', `mt-0.5 shrink-0 text-[10px] font-bold uppercase rounded px-1.5 py-0.5 ${it.kind === 'found' ? 'bg-status-free/15 text-[#157A45]' : 'bg-[#E04848]/10 text-[#B53535]'}`, it.kind);
      const text = el('div', 'flex-1 min-w-0');
      text.append(el('p', 'text-sm font-medium truncate', it.description), el('p', 'text-[11px] text-text-secondary', ago(it.created_at)));
      const done = el('button', 'shrink-0 text-[11px] font-semibold text-text-secondary border border-border rounded px-2 py-0.5 hover:bg-bg');
      done.type = 'button';
      done.textContent = 'Returned';
      done.title = 'The item was picked up or found again';
      done.addEventListener('click', async () => {
        done.disabled = true;
        try { await rest('rpc/resolve_lost_item', { item_id: it.id }); await refresh(); }
        catch (ex) { done.disabled = false; alert(`Could not update: ${ex.message}`); }
      });
      li.append(badge, text, done);
      list.append(li);
    }
  }

  function paintMarkers() {
    const counts = {};
    for (const it of items) counts[it.room_id] = (counts[it.room_id] || 0) + 1;
    for (const row of document.querySelectorAll('[data-room]')) {
      const r = App.get(App.data || {}, row.dataset.room);
      const id = r && (r.id || r.room);
      const n = id ? counts[id] || 0 : 0;
      if (row instanceof SVGElement) {                     // map room: red ring in the top-right corner
        let mark = row.querySelector('.lost-mark');
        if (!n) { if (mark) mark.remove(); continue; }
        const rect = row.querySelector('rect');
        if (!rect) continue;
        if (!mark) {
          mark = document.createElementNS(SVG, 'g');
          mark.setAttribute('class', 'lost-mark');
          const pulse = document.createElementNS(SVG, 'circle');
          pulse.setAttribute('class', 'lost-ring-pulse');
          const ring = document.createElementNS(SVG, 'circle');
          ring.setAttribute('class', 'lost-ring');
          const t = document.createElementNS(SVG, 'title');
          mark.append(pulse, ring, t);
          row.append(mark);
        }
        const x = +rect.getAttribute('x') + +rect.getAttribute('width') - 11, y = +rect.getAttribute('y') + 11;
        for (const c of mark.querySelectorAll('circle')) { c.setAttribute('cx', x); c.setAttribute('cy', y); c.setAttribute('r', 7); }
        mark.querySelector('title').textContent = `${n} lost & found item${n === 1 ? '' : 's'}`;
      } else if (row.tagName === 'TR') {                   // list row: small chip after the room id
        const cell = row.querySelector('td');
        let chip = cell && cell.querySelector('.lost-chip');
        if (!n) { if (chip) chip.remove(); continue; }
        if (cell && !chip) {
          chip = el('span', 'lost-chip ml-2 inline-flex items-center gap-1 rounded-full border border-[#E04848]/40 text-[#B53535] text-[11px] font-semibold px-2 py-0.5');
          cell.append(chip);
        }
        if (chip) chip.replaceChildren(icon('lucide:package-search'), document.createTextNode(`${n} lost & found`));
      }
    }
  }

  function paint() { paintPanel(); paintMarkers(); }

  // after each data load (every few seconds) refresh the items; after a room click, repaint the panel
  App.afterRender.push(() => { refresh(); });
  document.addEventListener('click', e => { if (e.target.closest && e.target.closest('[data-room]')) setTimeout(paintPanel); });
  document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest && e.target.closest('[data-room]')) setTimeout(paintPanel); });
})();
