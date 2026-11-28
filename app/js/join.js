/* Join requests (database: backend/supabase/migrations/20261128000700_join_requests.sql). Needs js/live-data.js.
   - window.Join: calls to the database, used by booking.js, the room panel below and room-screen.js.
   - Room panel (Timeline, Map, List): "Request to join" card for the selected room, and the answer to your request.
   Every browser gets its own guest user; ?user=2 in the address makes that tab demo user 2. */
(function () {
  const cfg = window.APP_CONFIG;

  // Users (no login yet): ?user=<id> switches this browser tab to that user until the tab is closed.
  // Otherwise every browser gets its own guest from the database on its first visit (rpc claim_guest).
  try {
    const use = id => {
      if (!(Number(id) > 0) || Number(id) === cfg.demoUserId) return;
      cfg.demoUserId = Number(id);
      if (window.App && window.App.load) window.App.load();   // bind.js already loaded as the config.js user: reload as this one
    };
    const fromUrl = new URLSearchParams(location.search).get('user');
    if (fromUrl) sessionStorage.setItem('demoUserId', fromUrl);
    const tabUser = sessionStorage.getItem('demoUserId'), guest = localStorage.getItem('guestUserId');
    if (tabUser) use(tabUser);
    else if (guest) use(guest);
    else if (!cfg.useStubs && document.body.dataset.page !== 'room-screen') {   // the wall screen books nothing
      window.LiveData.rest('rpc/claim_guest', {})
        .then(id => { localStorage.setItem('guestUserId', id); use(id); })
        .catch(err => console.error('Guest user:', err));   // e.g. migration not applied yet: stay the config.js user
    }
  } catch { /* storage blocked: keep config.js user */ }

  const rest = (path, body) => window.LiveData.rest(path, body);   // one Supabase helper for the whole app (js/live-data.js)
  const enc = encodeURIComponent;

  const Join = (window.Join = {
    rest,
    userId: () => cfg.demoUserId,
    setBookingOpen: (booking, open) => rest('rpc/set_booking_open', { booking_id: booking.id, user_id: cfg.demoUserId, open }),
    request: (roomId, message) => rest('rpc/request_join', { room_id: roomId, user_id: cfg.demoUserId, message }),
    answer: (requestId, accept) => rest('rpc/answer_join_request', { request_id: requestId, accept }),
    cancel: requestId => rest('rpc/cancel_join_request', { request_id: requestId, user_id: cfg.demoUserId }),
    // { room_id, capacity, people_count, status, seats_unknown, free_seats, booking_id, booking_title, booking_end, booking_user_id, open_to_join, pending_count }
    room: async roomId => (await rest(`v_join_rooms?room_id=eq.${enc(roomId)}`))[0],
    rooms: () => rest('v_join_rooms?select=room_id,open_to_join,booking_id&order=room_id'),
    pending: roomId => rest(`v_join_requests?room_id=eq.${enc(roomId)}&status=eq.pending&order=created_at`),
    // the newest request of this user for the room's running booking
    mine: async (roomId, bookingId) => (await rest(`v_join_requests?user_id=eq.${enc(cfg.demoUserId)}&room_id=eq.${enc(roomId)}&booking_id=eq.${enc(bookingId)}&order=id.desc&limit=1`))[0],
    mmss: sec => `${Math.floor(sec / 60)}:${String(Math.max(sec, 0) % 60).padStart(2, '0')}`,
  });

  // small DOM helper: text is always set as text (names and messages are user input)
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  Join.el = el;

  // ---- room panel card (pages with the "Book this room" button) ----
  const book = document.getElementById('right-panel-book-btn');
  if (!book || cfg.useStubs) return;

  const card = el('div', 'rounded-lg border border-border p-4 space-y-3');
  card.id = 'join-card';
  card.style.display = 'none';
  book.parentElement.insertBefore(card, book);

  const STATUS = {
    pending:   ['bg-amber-50 text-amber-900 border-status-ghost/30', 'lucide:clock', 'Waiting for the room to answer'],
    accepted:  ['bg-green-50 text-status-free border-status-free/30', 'lucide:check-circle', 'Accepted. Come in, a seat is yours.'],
    declined:  ['bg-red-50 text-status-occupied border-status-occupied/30', 'lucide:x-circle', 'Declined. Try another room.'],
    expired:   ['bg-bg text-text-secondary border-border', 'lucide:timer-off', 'No answer in 15 min. The request expired.'],
    cancelled: ['bg-bg text-text-secondary border-border', 'lucide:undo-2', 'You withdrew your request.'],
  };

  let roomId = null, key = '', mineNow = null, sending = false;
  const form = el('div', 'space-y-2');
  const textarea = el('textarea', 'w-full text-sm border border-border rounded-md p-2 focus:outline-none focus:border-primary');
  textarea.rows = 3; textarea.maxLength = 200; textarea.placeholder = 'I need a quiet seat for an hour to prepare for an exam.';
  textarea.setAttribute('aria-label', 'Message to the people in the room');
  const counter = el('span', 'tabular-nums', '0/200');
  const error = el('p', 'text-xs text-status-occupied');
  const send = el('button', 'w-full bg-surface text-primary font-semibold py-2 px-4 rounded-md border border-primary hover:bg-primary-tint transition-colors flex items-center justify-center gap-2');
  send.type = 'button';
  send.innerHTML = '<iconify-icon icon="lucide:send"></iconify-icon> Send request';
  const hintRow = el('div', 'flex justify-between text-[11px] text-text-secondary');
  hintRow.append(el('span', null, 'They see your name and message.'), counter);
  form.append(textarea, hintRow, error, send);
  textarea.addEventListener('input', () => { counter.textContent = `${textarea.value.length}/200`; error.textContent = ''; });

  const head = el('div', 'flex items-center justify-between');
  const title = el('h3', 'text-sm font-semibold flex items-center gap-1.5');
  title.innerHTML = '<iconify-icon icon="lucide:user-plus"></iconify-icon> Request to join';
  const seats = el('span', 'text-xs font-semibold');
  head.append(title, seats);
  const info = el('p', 'text-xs text-text-secondary');
  const answer = el('div');
  const screenLink = el('a', 'block text-[11px] text-center text-text-secondary hover:text-primary', 'Open the room screen');
  screenLink.target = '_blank';
  card.append(head, info, answer, form, screenLink);

  function showAnswer(r) {
    answer.replaceChildren();
    if (!r) return;
    const [cls, icon, text] = STATUS[r.status] || STATUS.expired;
    const box = el('div', `border rounded-md p-3 text-sm flex items-start gap-2 ${cls}`);
    const ic = el('iconify-icon', 'mt-0.5'); ic.setAttribute('icon', icon);
    const body = el('div', 'flex-1');
    body.append(el('div', 'font-semibold', text));
    if (r.status === 'pending') {
      const left = el('div', 'text-xs mt-0.5 tabular-nums');
      left.dataset.expiresAt = r.expires_at;
      body.append(left);
      const cancel = el('button', 'text-xs font-semibold underline mt-1', 'Withdraw request');
      cancel.type = 'button';
      cancel.addEventListener('click', async () => {
        cancel.disabled = true;
        try { await Join.cancel(r.id); } catch (err) { error.textContent = err.message; }
        refresh();
      });
      body.append(cancel);
    }
    box.append(ic, body);
    answer.append(box);
    tick();
  }
  function tick() {
    for (const left of card.querySelectorAll('[data-expires-at]')) {
      const sec = Math.round((new Date(left.dataset.expiresAt) - Date.now()) / 1000);
      left.textContent = sec > 0 ? `Expires in ${Join.mmss(sec)}` : 'Expiring…';
    }
  }
  setInterval(tick, 1000);

  async function refresh() {
    const id = window.App && App.data && App.data.selected && App.data.selected.id;
    if (!id) return;
    if (id !== roomId) { roomId = id; textarea.value = ''; counter.textContent = '0/200'; error.textContent = ''; }
    let room, mine;
    try {
      room = await Join.room(id);
      mine = room && room.booking_id ? await Join.mine(id, room.booking_id) : null;
    } catch (err) {
      console.error('Join requests:', err);   // e.g. the migration is not in the database yet
      card.style.display = 'none';
      return;
    }
    if (id !== roomId) return;                // another room was selected meanwhile
    screenLink.href = `room-screen.html?room=${enc(id)}`;

    const own = room && room.booking_user_id === cfg.demoUserId;
    const full = room && !room.seats_unknown && room.free_seats <= 0;
    const newKey = JSON.stringify([id, room && room.booking_id, room && room.open_to_join, room && room.free_seats, own, mine && mine.id, mine && mine.status]);
    if (newKey === key) return;
    key = newKey;
    mineNow = mine;

    if (!room || !room.booking_id) { card.style.display = 'none'; return; }   // nobody booked it now: just book it
    card.style.display = '';
    seats.textContent = room.seats_unknown ? 'Seats unknown' : `${room.free_seats} of ${room.capacity} seats free`;
    seats.className = `text-xs font-semibold ${room.seats_unknown ? 'text-text-secondary' : room.free_seats > 0 ? 'text-status-free' : 'text-status-occupied'}`;
    showAnswer(own ? null : mine);

    let canAsk = false;
    if (!room.open_to_join) info.textContent = own ? 'Your booking is private (Only us).' : 'This booking is private. Join requests are off.';
    else if (own) info.textContent = `Your booking is open to join requests. ${room.pending_count} waiting on the room screen.`;
    else if (full) info.textContent = 'The room is full right now.';
    else {
      info.textContent = `Booked${room.booking_title ? ` for "${room.booking_title}"` : ''}. The group can let you in.` +
        (room.seats_unknown ? ' The sensor is offline, so free seats are unknown.' : '');
      canAsk = !(mine && mine.status === 'pending');
    }
    form.style.display = canAsk ? '' : 'none';
    screenLink.style.display = room.open_to_join ? '' : 'none';
  }

  send.addEventListener('click', async () => {
    const message = textarea.value.trim();
    if (!message) { error.textContent = 'Write a short message first.'; textarea.focus(); return; }
    if (sending || !roomId) return;
    sending = true; send.disabled = true;
    try {
      await Join.request(roomId, message);
      textarea.value = ''; counter.textContent = '0/200';
      key = '';
      await refresh();
    } catch (err) {
      error.textContent = `${err.message}.`;
    } finally {
      sending = false; send.disabled = false;
    }
  });

  window.App = window.App || {};
  App.afterRender = App.afterRender || [];
  App.afterRender.push(() => refresh());       // every page refresh (5 s) and every room selection
  document.addEventListener('click', e => { if (e.target.closest && e.target.closest('[data-room]')) setTimeout(refresh, 50); });
})();
