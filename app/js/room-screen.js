// Room screen (room-screen.html?room=Z.3.03): join requests for the booking running now, with Accept / Decline.
// Asks the database every 3 s (js/join.js); a request nobody answers disappears when it expires (15 min).
(function () {
  const $ = id => document.getElementById(id);
  const { el } = window.Join;
  const TZ = 'Europe/Vienna';
  const time = d => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(d));
  const ago = d => { const m = Math.floor((Date.now() - new Date(d)) / 60000); return m < 1 ? 'just now' : `${m} min ago`; };

  const params = new URLSearchParams(location.search);
  let roomId = params.get('room');
  const list = $('rs-list'), flash = $('rs-flash'), pick = $('rs-pick');
  const setChip = (id, icon, text) => { const c = $(id); c.querySelector('iconify-icon').setAttribute('icon', icon); c.querySelector('span').textContent = text; };

  let shownKey = '';
  const busy = new Set();   // requests being answered right now

  function showFlash(ok, text) {
    flash.textContent = text;
    flash.className = `mt-6 rounded-xl p-4 text-lg font-semibold text-center pop-in ${ok ? 'bg-status-free' : 'bg-white/15'}`;
    clearTimeout(showFlash.t);
    showFlash.t = setTimeout(() => flash.classList.add('hidden'), 3000);
  }

  function requestCard(r) {
    const card = el('article', 'bg-white text-text rounded-2xl p-5 md:p-6 pop-in');
    const meta = el('div', 'flex justify-between text-sm text-text-secondary');
    meta.append(el('span', null, `Join request · ${ago(r.created_at)}`));
    const left = el('span', 'tabular-nums');
    left.dataset.expiresAt = r.expires_at;
    meta.append(left);
    const name = el('h2', 'mt-2 text-2xl font-semibold', r.user_name);
    const msg = el('p', 'mt-2 text-lg leading-relaxed', `“${r.message}”`);
    const row = el('div', 'mt-5 grid grid-cols-2 gap-3');
    const decline = el('button', 'py-4 rounded-xl text-lg font-semibold border-2 border-status-occupied text-status-occupied bg-white active:scale-[.98] disabled:opacity-50', 'Decline');
    const accept = el('button', 'py-4 rounded-xl text-lg font-semibold bg-status-free text-white active:scale-[.98] disabled:opacity-50', 'Accept');
    decline.type = accept.type = 'button';
    const answer = async ok => {
      busy.add(r.id); decline.disabled = accept.disabled = true;
      try {
        await window.Join.answer(r.id, ok);
        showFlash(ok, ok ? `Accepted · ${r.user_name} is on the way` : `Declined · ${r.user_name} has been told`);
        card.remove();
      } catch (err) {
        showFlash(false, err.message);
        decline.disabled = accept.disabled = false;
      } finally {
        busy.delete(r.id);
        shownKey = '';
        refresh();
      }
    };
    decline.addEventListener('click', () => answer(false));
    accept.addEventListener('click', () => answer(true));
    row.append(decline, accept);
    card.append(meta, name, msg, row);
    return card;
  }

  function empty(text, sub) {
    const box = el('div', 'border-2 border-dashed border-[#85B7EB]/60 rounded-2xl p-10 text-center text-[#B5D4F4]');
    box.append(el('p', 'text-xl', text));
    if (sub) box.append(el('p', 'mt-2 text-sm text-white/60', sub));
    return box;
  }

  function tick() {
    $('rs-clock').textContent = time(Date.now());
    for (const left of document.querySelectorAll('[data-expires-at]')) {
      const sec = Math.round((new Date(left.dataset.expiresAt) - Date.now()) / 1000);
      left.textContent = sec > 0 ? `expires in ${window.Join.mmss(sec)}` : 'expiring…';
    }
  }

  async function fillPicker() {
    try {
      const rooms = await window.Join.rooms();
      pick.replaceChildren(...rooms.map(r => {
        const o = new Option(`${r.room_id}${r.open_to_join ? ' · open' : ''}`, r.room_id);
        o.selected = r.room_id === roomId;
        return o;
      }));
      if (!roomId && rooms.length) { roomId = (rooms.find(r => r.open_to_join) || rooms[0]).room_id; refresh(); }
    } catch (err) { console.error('Room list:', err); }
  }
  pick.addEventListener('change', () => {
    roomId = pick.value;
    history.replaceState(null, '', `?room=${encodeURIComponent(roomId)}`);
    shownKey = '';
    refresh();
  });

  async function refresh() {
    if (!roomId) return;
    $('rs-room').textContent = roomId;
    document.title = `Smart Campus - ${roomId} screen`;
    let room, pending;
    try {
      [room, pending] = await Promise.all([window.Join.room(roomId), window.Join.pending(roomId)]);
    } catch (err) {
      $('rs-booking').textContent = `Cannot reach the database: ${err.message}`;
      return;
    }
    if (!room) { $('rs-booking').textContent = 'Unknown room'; list.replaceChildren(); return; }

    $('rs-booking').textContent = room.booking_id
      ? `${room.booking_title || 'Booked'} · until ${time(room.booking_end)}`
      : 'Not booked right now';
    setChip('rs-people', 'lucide:users', `${room.seats_unknown ? '?' : room.people_count} / ${room.capacity} people`);
    setChip('rs-seats', 'lucide:armchair', room.seats_unknown ? 'Seats unknown (sensor offline)' : `${room.free_seats} ${room.free_seats === 1 ? 'seat' : 'seats'} free`);
    setChip('rs-mode', room.open_to_join ? 'lucide:user-plus' : 'lucide:lock', room.open_to_join ? 'Open to join requests' : 'Private booking');
    $('rs-mode').style.display = room.booking_id ? '' : 'none';   // no booking running: nothing is private or open

    const visible = pending.filter(r => !busy.has(r.id));
    const key = JSON.stringify([room.booking_id, room.open_to_join, visible.map(r => r.id)]);
    if (key === shownKey) return;              // keep the cards (and their buttons) as they are
    shownKey = key;
    if (visible.length) list.replaceChildren(...visible.map(requestCard));
    else if (!room.booking_id) list.replaceChildren(empty('No booking running', 'Join requests appear here while the room is booked.'));
    else if (!room.open_to_join) list.replaceChildren(empty('This booking is private', 'The booker chose "Only us".'));
    else list.replaceChildren(empty('No requests right now', 'New requests appear here automatically.'));
    tick();
  }

  if (window.APP_CONFIG.useStubs) { $('rs-booking').textContent = 'Stub mode: set useStubs: false in js/config.js'; return; }
  tick();
  setInterval(tick, 1000);
  fillPicker();
  refresh();
  setInterval(refresh, 3000);
})();
