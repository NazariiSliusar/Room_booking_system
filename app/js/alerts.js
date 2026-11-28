/* Availability alerts: "Notify me when this time is free" (database: backend/supabase/migrations/20261128001000_availability_alerts.sql).
   Needs js/live-data.js; load after js/join.js (that one switches the demo user with ?user=2).
   - window.Alerts: calls to the database, used by booking.js.
   - Every page: a card for each new notification ("Z.3.03 is free now -> Book it"), and a count on "My bookings" in the menu.
   - My bookings: the "Availability alerts" list with Cancel.
   A notification never books anything: "Book it" opens the booking form, which checks the time again. */
(function () {
  const cfg = window.APP_CONFIG;
  if (cfg.useStubs) return;

  const TZ = 'Europe/Vienna';
  const rest = (path, body) => window.LiveData.rest(path, body);
  const enc = encodeURIComponent;
  const user = () => cfg.demoUserId;
  const time = d => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(d));
  const day = d => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(d)).replace(',', '');
  // shortcut (same as live-data.js): dates and times are read in the browser's time zone, correct in Austria
  const localDate = d => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
  const at = (date, hhmm) => new Date(`${date}T${hhmm}:00`);
  const localTime = d => { const x = new Date(d), p = n => String(n).padStart(2, '0'); return `${p(x.getHours())}:${p(x.getMinutes())}`; };

  const Alerts = (window.Alerts = {
    // { room, date: 'YYYY-MM-DD', start: 'HH:MM', end: 'HH:MM', email } -> the watch (a second click returns the same one)
    watch: s => rest('rpc/watch_slot', { room_id: s.room, user_id: user(), start_at: at(s.date, s.start).toISOString(), end_at: at(s.date, s.end).toISOString(), email: s.email || null }),
    cancel: id => rest('rpc/cancel_watch', { watch_id: id, user_id: user() }),
    read: id => rest('rpc/read_notification', { notification_id: id, user_id: user() }),
    watches: () => rest(`v_watches?user_id=eq.${enc(user())}&order=created_at.desc&limit=20`),
    unread: () => rest(`notifications?user_id=eq.${enc(user())}&read_at=is.null&order=created_at`),
    // the booking form with this room and time filled in; &alert= marks the notification as read there
    link: n => `booking.html?room=${enc(n.room_id)}&date=${localDate(n.start_at)}&start=${localTime(n.start_at)}&end=${localTime(n.end_at)}` + (n.id ? `&alert=${n.id}` : ''),
    label: x => `${day(x.start_at)}, ${time(x.start_at)}–${time(x.end_at)}`,
  });

  // small DOM helper: text is always set as text
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const icon = (name, cls) => { const i = el('iconify-icon', cls); i.setAttribute('icon', name); return i; };

  // ---- new notifications: cards in the corner of every page ----
  // bottom-left, over the sidebar: on the right they covered "Book this room" and the booking form's Confirm button
  const stack = el('div', 'fixed bottom-4 left-4 z-50 flex flex-col gap-2 w-56 max-w-[calc(100vw-2rem)]');
  stack.id = 'alert-stack';
  stack.setAttribute('aria-live', 'polite');
  document.body.append(stack);
  const openedHere = Number(new URLSearchParams(location.search).get('alert')) || null;   // booking.js handles that one
  const hidden = new Set();

  function card(n) {
    const box = el('div', 'bg-surface border border-status-free/50 rounded-lg shadow-lg p-4 flex items-start gap-3');
    box.dataset.notification = n.id;
    box.append(icon('lucide:bell-ring', 'text-status-free text-xl mt-0.5'));
    const body = el('div', 'flex-1 min-w-0');
    body.append(el('p', 'text-sm font-semibold', `${n.room_id} is free now`));
    body.append(el('p', 'text-xs text-text-secondary tabular-nums mt-0.5', Alerts.label(n)));
    body.append(el('p', 'text-[11px] text-text-secondary mt-1', 'Not booked yet. Someone else may take it first.'));
    const go = el('a', 'inline-flex items-center gap-1.5 mt-2 bg-primary text-white text-xs font-semibold px-3 py-1.5 rounded-md hover:bg-primary-dark');
    go.href = Alerts.link(n);
    go.append(icon('lucide:calendar-plus'), document.createTextNode('Book it'));
    body.append(go);
    const close = el('button', 'text-text-secondary hover:text-text');
    close.type = 'button';
    close.setAttribute('aria-label', 'Dismiss');
    close.append(icon('lucide:x'));
    close.addEventListener('click', async () => {
      hidden.add(n.id);
      box.remove();
      try { await Alerts.read(n.id); } catch (err) { console.error('Alerts:', err); }
      refresh();
    });
    box.append(body, close);
    return box;
  }

  let badge = null;
  function setBadge(count) {
    const nav = document.getElementById('nav-bookings');
    if (!nav) return;
    if (!badge) { badge = el('span', 'ml-auto bg-status-free text-white text-[11px] font-bold rounded-full min-w-5 h-5 px-1.5 flex items-center justify-center tabular-nums'); nav.append(badge); }
    badge.textContent = count;
    badge.title = `${count} room alert${count === 1 ? '' : 's'}`;
    badge.style.display = count ? '' : 'none';
  }

  let shownKey = '';
  async function refresh() {
    if (document.getElementById('mb-alerts')) renderMyAlerts();   // the list does not wait for the cards below
    let list;
    try { list = await Alerts.unread(); } catch (err) { console.error('Alerts:', err); return; }   // e.g. migration not applied yet
    list = list.filter(n => n.id !== openedHere && !hidden.has(n.id));
    setBadge(list.length);
    const key = list.map(n => n.id).join(',');
    if (key !== shownKey) { shownKey = key; stack.replaceChildren(...list.slice(-2).map(card)); }
  }

  // ---- My bookings: "Availability alerts" ----
  const STATUS = {
    active:    ['bg-amber-50 text-[#8A6400] border-status-ghost/40', 'lucide:bell', 'Waiting'],
    notified:  ['bg-status-free/15 text-[#157A45] border-status-free/40', 'lucide:bell-ring', 'Free now'],
    cancelled: ['bg-bg text-text-secondary border-border', 'lucide:bell-off', 'Cancelled'],
    expired:   ['bg-bg text-text-secondary border-border', 'lucide:timer-off', 'Expired'],
  };
  let listKey = '';
  async function renderMyAlerts() {
    const box = document.getElementById('mb-alerts-list');
    if (!box) return;
    let rows;
    try { rows = await Alerts.watches(); } catch (err) { console.error('Alerts:', err); return; }
    rows = rows.filter(r => r.status !== 'cancelled');   // removed / cancelled alerts leave the list
    const key = JSON.stringify(rows.map(r => [r.id, r.status, r.email]));
    if (key === listKey) return;
    listKey = key;
    const count = document.getElementById('mb-alerts-count');
    const waiting = rows.filter(r => r.status === 'active').length;
    if (count) count.textContent = `${waiting} waiting`;
    if (!rows.length) {
      box.replaceChildren(el('p', 'px-4 py-3 text-sm text-text-secondary', 'No alerts. When the time you want is booked, choose "Notify me when this time is free" on the booking form.'));
      return;
    }
    box.replaceChildren(...rows.map(r => {
      const row = el('div', 'flex items-center justify-between gap-4 px-4 py-3');
      row.dataset.watch = r.id;
      const left = el('div', 'flex items-center gap-3 min-w-0');
      left.append(el('span', 'font-semibold', r.room_id), el('span', 'text-sm tabular-nums text-text-secondary', Alerts.label(r)));
      const [cls, ic, text] = STATUS[r.status] || STATUS.expired;
      const chip = el('span', `inline-flex items-center gap-1.5 border px-2 py-0.5 rounded-md text-xs font-semibold ${cls}`);
      chip.append(icon(ic), document.createTextNode(text));
      left.append(chip);
      if (r.email) {
        const mail = el('span', 'text-xs text-text-secondary inline-flex items-center gap-1 truncate');
        mail.title = 'Email for this alert';
        mail.append(icon('lucide:mail'), document.createTextNode(r.email));
        left.append(mail);
      }
      const right = el('div', 'flex items-center gap-2 flex-shrink-0');
      if (r.status === 'active') {
        const cancel = el('button', 'inline-flex items-center gap-1.5 bg-surface text-text text-sm font-semibold px-3 py-1.5 rounded-md border border-border hover:bg-bg');
        cancel.type = 'button';
        cancel.append(icon('lucide:bell-off'), document.createTextNode('Cancel'));
        cancel.addEventListener('click', async () => {
          cancel.disabled = true;
          try { await Alerts.cancel(r.id); } catch (err) { alert(`Alert not cancelled: ${err.message}`); }
          listKey = '';
          renderMyAlerts();
        });
        right.append(cancel);
      } else if (r.status === 'notified' && new Date(r.start_at) > Date.now()) {
        const go = el('a', 'inline-flex items-center gap-1.5 bg-primary text-white text-sm font-semibold px-3 py-1.5 rounded-md hover:bg-primary-dark');
        go.href = Alerts.link({ ...r, id: r.notification_id });
        go.append(icon('lucide:calendar-plus'), document.createTextNode('Book it'));
        right.append(go);
      }
      if (r.status === 'notified') {                     // a fired alert can be removed from the list
        const remove = el('button', 'inline-flex items-center gap-1.5 bg-surface text-text text-sm font-semibold px-3 py-1.5 rounded-md border border-border hover:bg-bg');
        remove.type = 'button';
        remove.append(icon('lucide:x'), document.createTextNode('Remove'));
        remove.addEventListener('click', async () => {
          remove.disabled = true;
          try {
            await Alerts.cancel(r.id);
            if (r.notification_id && !r.read_at) await Alerts.read(r.notification_id);   // its pop-up card and badge go too
          } catch (err) { alert(`Alert not removed: ${err.message}`); }
          refresh();
          listKey = '';
          renderMyAlerts();
        });
        right.append(remove);
      }
      row.append(left, right);
      return row;
    }));
  }

  Alerts.refresh = () => { listKey = ''; return refresh(); };   // My bookings calls this after a cancel
  refresh();
  setInterval(refresh, 10000);
})();
