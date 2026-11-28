// My bookings, live mode: cards built from the user's bookings, with working actions.
// - Edit: opens the booking page with the current times (allowed 60+ min before start)
// - Cancel: cancels a booking that has not started, at any time (time changes stay locked 60 min before start)
// - Release room now: ends a running booking early, so the room is free for others
// - I'm on my way: hides the "will be released" warning; the rule does not change (the camera must see someone in time)
// With stubs the designed cards stay as they are.
(function () {
  const App = (window.App = window.App || {});
  App.afterRender = App.afterRender || [];
  if (window.APP_CONFIG.useStubs) return;

  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const icon = name => { const i = document.createElement('iconify-icon'); i.setAttribute('icon', name); return i; };
  const BTN = 'inline-flex items-center gap-1.5 text-sm font-semibold px-3 py-1.5 rounded-md';
  const PRIMARY = `${BTN} bg-primary text-white hover:bg-primary-dark`;
  const SECONDARY = `${BTN} bg-surface text-text border border-border hover:bg-bg`;
  const DISABLED = `${BTN} bg-bg text-text-secondary border border-border cursor-not-allowed`;
  const BADGE = {
    ghost: ['Ghost, empty', 'lucide:hourglass', 'bg-status-ghost/20 text-[#8A6400] border-status-ghost border-dashed'],
    occupied: ['In use', 'lucide:users', 'bg-status-occupied/15 text-[#B53535] border-status-occupied/40'],
    running: ['Running', 'lucide:play', 'bg-status-free/15 text-[#157A45] border-status-free/40'],
    offline: ['No sensor data', 'lucide:wifi-off', 'bg-[#EEF1F5] text-text-secondary border-[#8A94A3] border-dashed'],
    booked: ['Booked', 'lucide:calendar-clock', 'bg-status-reserved/15 text-[#553C9E] border-status-reserved/40'],
  };
  const PANEL_BADGE = {
    free: 'bg-status-free/10 text-status-free border border-status-free/30',
    reserved: 'bg-status-reserved/10 text-status-reserved border border-status-reserved/30',
    occupied: 'bg-status-occupied/10 text-status-occupied border border-status-occupied/30',
    ghost: 'bg-amber-50 text-status-ghost border border-status-ghost/30 border-dashed',
    offline: 'bg-bg text-text-secondary border border-border border-dashed',
  };
  const acknowledged = new Set(); // bookings where "I'm on my way" was pressed (this page visit)

  // ---------------------------------------------------------------- toast
  const toast = $('mb-toast');
  const toastText = toast && toast.querySelector('span.text-sm');
  const toastIcon = toast && toast.querySelector('iconify-icon');
  const toastUndo = toast && toast.querySelector('button');
  if (toast) toast.style.display = 'none';
  if (toastUndo) toastUndo.style.display = 'none';
  function say(ok, text) {
    if (!toast) return;
    toastText.textContent = text;
    toastIcon.setAttribute('icon', ok ? 'lucide:check-circle' : 'lucide:alert-circle');
    toastIcon.setAttribute('class', `text-xl ${ok ? 'text-status-free' : 'text-status-occupied'}`);
    toast.style.display = '';
  }

  // ---------------------------------------------------------------- actions
  async function run(button, question, action, done) {
    if (question && !window.confirm(question)) return;
    if (button) button.disabled = true;
    try {
      await action();
      say(true, done);
      await App.load();
      if (window.Alerts && window.Alerts.refresh) window.Alerts.refresh();   // an alert on this time may fire now
    } catch (err) {
      say(false, `${err.message}.`);
      if (button) button.disabled = false;
    }
  }
  const cancel = (b, button) => run(button, `Cancel ${b.room}, ${b.time}?`, () => window.Api.cancelBooking(b), `Booking cancelled: ${b.room}, ${b.time}`);
  const release = (b, button) => run(button, `Release ${b.room} now? The room becomes free for others.`, () => window.Api.endBooking(b), `Room released: ${b.room}. Thanks for freeing it.`);
  function onMyWay(b) {
    acknowledged.add(b.id);
    say(true, `OK. ${b.room} stays yours while the timer runs: once the camera sees you, it is no longer released.`);
    App.render(App.data);
    for (const hook of App.afterRender) hook(App.data);
  }

  function button(cls, iconName, text, onClick, title) {
    const b = el('button', cls);
    b.type = 'button';
    b.append(icon(iconName), document.createTextNode(text));
    if (onClick) b.addEventListener('click', () => onClick(b)); else { b.disabled = true; if (title) b.title = title; }
    return b;
  }
  function editLink(b) {
    const a = el('a', SECONDARY);
    a.href = `booking.html?room=${encodeURIComponent(b.room)}&date=${b.localDate}&edit=${encodeURIComponent(b.id)}`;
    a.append(icon('lucide:pencil'), document.createTextNode('Edit'));
    return a;
  }

  // ---------------------------------------------------------------- cards
  function card(b, path, showDate) {
    const kind = !b.started ? 'booked' : b.roomStatus === 'ghost' ? 'ghost' : b.roomStatus === 'occupied' ? 'occupied'
      : b.roomStatus === 'offline' ? 'offline' : 'running';
    const ghost = kind === 'ghost';
    const c = el('div', `bg-surface border rounded-lg p-4 ${ghost ? 'border-status-ghost' : 'border-border'}`);
    c.dataset.live = '';
    const row = el('div', 'flex items-start justify-between gap-4');
    const left = el('div');
    const head = el('div', 'flex items-center gap-3');
    const [label, iconName, cls] = BADGE[kind];
    const badge = el('span', `inline-flex items-center gap-1.5 border px-2.5 py-1 rounded-md text-sm font-semibold ${cls}`);
    badge.append(icon(iconName), document.createTextNode(label));
    head.append(el('span', 'text-[18px] font-semibold tracking-tight', b.room), badge);
    left.append(head, el('div', 'text-sm text-text-secondary mt-1 tabular-nums',
      `${showDate ? `${b.date}, ` : ''}${b.time} (${b.durationMinutes} min)${b.hasTitle ? `, ${b.title}` : ''}`));

    const actions = el('div', 'flex items-center gap-2 flex-shrink-0');
    if (b.started) {
      if (ghost && !acknowledged.has(b.id)) actions.append(button(PRIMARY, 'lucide:footprints', "I'm on my way", () => onMyWay(b)));
      actions.append(button(SECONDARY, 'lucide:log-out', 'Release room now', btn => release(b, btn)));
    } else if (b.canChange) {
      actions.append(editLink(b), button(SECONDARY, 'lucide:x', 'Cancel', btn => cancel(b, btn)));
    } else {
      const why = `Time changes are locked less than ${b.lockMin} min before start`;
      actions.append(button(DISABLED, 'lucide:lock', 'Edit', null, why), button(SECONDARY, 'lucide:x', 'Cancel', btn => cancel(b, btn)));
    }
    row.append(left, actions);
    c.append(row);

    if (ghost) {
      const warn = el('div', 'mt-3 flex items-center gap-3 bg-amber-50 border border-status-ghost/40 rounded-md px-3 py-2.5');
      const p = el('p', 'text-sm font-semibold text-[#6B4E00]');
      const t = el('span', 'tabular-nums', b.releasesIn || '');
      t.dataset.field = `${path}.releasesIn`;                   // ticks every second (live-view.js)
      if (acknowledged.has(b.id)) p.append('Room held for you. Released in ', t, ' unless the camera sees someone.');
      else p.append('Your booking will be released in ', t, ' if the room stays empty');
      warn.append(icon('lucide:alert-triangle'), p);
      c.append(warn);
    } else if (!b.started && !b.canChange) {
      const note = el('p', 'mt-3 text-sm text-text-secondary flex items-center gap-2');
      note.append(icon('lucide:lock'), document.createTextNode(`Time changes are locked less than ${b.lockMin} min before start (starts in ${b.startsInMinutes} min). You can still cancel.`));
      c.append(note);
    }
    return c;
  }

  function fillSection(id, items, path, showDate, emptyText) {
    const section = $(id);
    if (!section) return;
    for (const child of [...section.children].slice(1)) child.remove();   // keep the heading row
    if (!items.length) section.append(el('p', 'text-sm text-text-secondary', emptyText));
    items.forEach((b, i) => section.append(card(b, `${path}.${i}`, showDate)));
  }

  function fillHistory(items) {
    const section = $('mb-history');
    const list = section && section.children[1];
    if (!list) return;
    list.replaceChildren();
    if (!items.length) list.append(el('p', 'px-4 py-3 text-sm text-text-secondary', 'No past bookings yet.'));
    const ICON = { cancelled: 'lucide:x-circle', released: 'lucide:hourglass', completed: 'lucide:check-circle' };
    for (const h of items) {
      const row = el('div', 'flex items-center justify-between px-4 py-3 text-text-secondary');
      const l = el('div', 'flex items-center gap-3');
      l.append(el('span', 'font-semibold text-text', h.room), el('span', 'text-sm tabular-nums', h.when));
      const r = el('span', 'text-sm flex items-center gap-1.5');
      r.append(icon(ICON[h.status] || 'lucide:circle'), document.createTextNode(h.result));
      row.append(l, r);
      list.append(row);
    }
  }

  // ---------------------------------------------------------------- right panel
  function fillPanel(data) {
    const panel = $('mb-panel');
    const b = data.selected;
    if (!panel) return;
    panel.style.display = b ? '' : 'none';
    if (!b) return;
    const badge = $('mb-panel-status');
    if (badge && PANEL_BADGE[b.roomStatus]) badge.className = `${PANEL_BADGE[b.roomStatus]} px-3 py-1.5 rounded-md flex items-center gap-1.5 font-semibold text-sm`;
    // "Workshop · Today 13:00–14:30" / "Your booking · Sun 29 Nov 10:00–11:00"
    const titleEl = panel.querySelector('[data-field="selected.title"]');
    const line = titleEl && titleEl.parentElement;
    if (line) line.textContent = `${b.title} · ${b.isToday ? 'Today' : b.date} ${b.time}`;
    // people now / empty for only mean something once the booking has started
    const stats = panel.querySelector('.grid');
    if (stats) stats.style.display = b.started ? '' : 'none';
    const ghost = b.started && b.roomStatus === 'ghost';
    const ghostBox = $('mb-panel-ghost');
    if (ghostBox) ghostBox.style.display = ghost ? '' : 'none';
    const onWay = $('mb-panel-on-my-way');
    if (onWay) {
      onWay.style.display = ghost && !acknowledged.has(b.id) ? '' : 'none';
      onWay.onclick = e => { e.preventDefault(); onMyWay(b); };
    }
    const second = $('mb-panel-release');
    if (second) {
      const started = b.started;
      second.replaceChildren(icon(started ? 'lucide:log-out' : 'lucide:x'), document.createTextNode(started ? 'Release room now' : 'Cancel booking'));
      second.disabled = false;                              // cancel / release: allowed at any time
      second.title = '';
      second.classList.toggle('opacity-50', second.disabled);
      second.classList.toggle('cursor-not-allowed', second.disabled);
      second.onclick = () => (started ? release(b, second) : cancel(b, second));
    }
  }

  let countBox = null;
  App.afterRender.push(data => {
    fillSection('mb-today', data.today || [], 'today', false, 'Nothing booked for today.');
    fillSection('mb-upcoming', data.upcoming || [], 'upcoming', true, 'No upcoming bookings.');
    // the first render replaces the "<span data-field> booking" line, so keep its box for the next renders
    countBox = countBox || (document.querySelector('[data-field="upcomingCount"]') || {}).parentElement || null;
    const n = (data.upcoming || []).length;
    if (countBox) countBox.textContent = `${n} ${n === 1 ? 'booking' : 'bookings'}`;
    fillHistory(data.history || []);
    const empty = $('mb-empty');
    if (empty) empty.style.display = (data.today || []).length + (data.upcoming || []).length + (data.history || []).length ? 'none' : '';
    fillPanel(data);
  });
})();
