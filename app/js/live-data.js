// Live data from Supabase (REST), returned in the same shape as stub-data.js, so the pages do not change.
// Map and list: which database room fills which designed room/row is set in config.js -> roomSlots.
// Timeline: one row per room of the chosen floor.
(function () {
  const TZ = 'Europe/Vienna';
  const LABEL = { free: 'Free', reserved: 'Reserved', occupied: 'Occupied', ghost: 'Ghost', offline: 'Offline' };
  // noise scale from the board: 1 silent (<40 dB) · 2 quiet · 3 moderate · 4 noisy · 5 too loud (>=70 dB)
  const NOISE_SCALE_LABEL = { 1: 'Silent', 2: 'Quiet', 3: 'Moderate', 4: 'Noisy', 5: 'Too loud' };
  const noiseLabel = (scale, people) =>
    scale ? (scale <= 2 && !people ? `${NOISE_SCALE_LABEL[scale]}, nobody here` : NOISE_SCALE_LABEL[scale]) : undefined;
  const cfg = () => window.APP_CONFIG;

  const time = d => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(d));
  const day = d => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(d)).replace(',', '');
  const span = b => `${time(b.start_at)}–${time(b.end_at)}`;
  const minutes = (a, b) => Math.round((new Date(b) - new Date(a)) / 60000);
  const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const enc = encodeURIComponent;
  const todayIso = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
  // shortcut: "YYYY-MM-DD HH:MM" is read in the browser's time zone; correct for users in Austria (Europe/Vienna).
  // '24:00' = midnight at the end of that day (a booking may run until midnight)
  const at = (date, hhmm = '00:00') => hhmm === '24:00'
    ? new Date(new Date(`${date}T00:00:00`).getTime() + 24 * 3600e3)
    : new Date(`${date}T${hhmm}:00`);

  async function rest(path, body) {
    const { supabaseUrl, supabaseAnonKey } = cfg();
    if (!supabaseAnonKey) throw new Error('Set supabaseAnonKey in js/config.js');
    const res = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { apikey: supabaseAnonKey, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      let message = `HTTP ${res.status}`;
      try { message = (await res.json()).message || message; } catch { /* not JSON */ }
      throw new Error(message); // trigger messages, e.g. "Room is already booked at this time"
    }
    return res.status === 204 ? null : res.json();
  }

  // Everything a page needs about rooms for one day.
  async function load(date) {
    const from = at(date).toISOString();
    const to = new Date(at(date).getTime() + 24 * 3600e3).toISOString();
    const [buildings, floors, rooms, status, bookings, settings] = await Promise.all([
      rest('buildings?select=id,name&order=id'),
      rest('floors?select=id,building_id,number,name,is_default&order=sort_order'),
      rest('rooms?select=id,floor_id,name,type,capacity'),
      rest('v_room_status?select=room_id,status,people_count,releases_in_sec,empty_for_sec,noise_db,voice,noise_level,noise_scale,camera'),
      rest(`bookings?select=id,room_id,user_id,title,start_at,end_at&status=eq.active&start_at=lt.${enc(to)}&end_at=gt.${enc(from)}&order=start_at`),
      rest('settings?select=key,value'),
    ]);
    const byId = (list, key = 'id') => Object.fromEntries(list.map(x => [x[key], x]));
    const dayStart = at(date).getTime();
    const setting = (key, fallback) => { const s = settings.find(x => x.key === key); return s ? s.value : fallback; };
    return { buildings, floors, floorById: byId(floors), rooms: byId(rooms), status: byId(status, 'room_id'), bookings, dayStart,
             minGapMin: setting('min_gap_min', 30), lockMin: setting('edit_lock_min', 60), leadMin: setting('min_lead_min', 30) };
  }

  function roomView(c, id) {
    const r = c.rooms[id];
    if (!r) return undefined; // room not in the database: the row keeps its stub text
    const st = c.status[id] || {};
    const now = Date.now();
    const mine = c.bookings.filter(b => b.room_id === id);
    const current = mine.find(b => new Date(b.start_at) <= now && new Date(b.end_at) > now);
    const next = mine.find(b => new Date(b.start_at) > now);
    const statusLabel = LABEL[st.status] || st.status;
    // offline board: its last people count, noise and camera state are old, so they are not shown and do not block booking
    const offline = st.status === 'offline';
    const people = offline ? '?' : st.people_count ?? 0;
    const booking = current ? `${current.title || 'Booked'}, until ${time(current.end_at)}`
      : next ? `${span(next)}, ${next.title || 'Booked'}` : 'Free all day';
    return {
      // map label must fit a small room: last word of the name ('Stiller Lesesaal' -> 'Lesesaal') or the id suffix ('03')
      id, room: id, label: r.name ? r.name.split(' ').pop() : id.split('.').pop(), type: r.type, floor: (c.floorById[r.floor_id] || {}).name,
      capacity: r.capacity, seats: r.capacity, people, status: st.status, statusLabel,
      releasesIn: st.releases_in_sec != null ? mmss(st.releases_in_sec) : undefined,
      // for the ticking countdown (live-view.js): when the release happens, and how long the whole wait is
      releasesAt: st.releases_in_sec != null ? now + st.releases_in_sec * 1000 : undefined,
      releaseTotalSec: st.releases_in_sec != null ? st.releases_in_sec + (st.empty_for_sec || 0) : undefined,
      emptyMinutes: st.empty_for_sec != null ? Math.floor(st.empty_for_sec / 60) : undefined,
      // sound, classified on the board: too_loud | noisy | quiet | empty (null: no microphone data)
      noiseLevel: offline ? undefined : st.noise_level || undefined, noiseDb: offline ? undefined : st.noise_db ?? undefined, voice: !offline && !!st.voice,
      noiseScale: offline ? undefined : st.noise_scale ?? undefined, noiseLabel: noiseLabel(st.noise_scale, people),
      camera: offline ? undefined : st.camera || undefined,
      cameraLabel: offline ? undefined : st.camera === 'active' ? 'Camera active' : st.camera === 'asleep' ? 'Camera asleep · wakes on sound or card' : undefined,
      booking, summary: `${id}, ${statusLabel}, ${people} people${!offline && st.noise_scale ? `, noise ${st.noise_scale}/5` : ''}. ${booking}`,
      // startMin / endMin: minutes from the start of the shown day (timeline positions)
      bookings: mine.map(b => ({
        title: b.title || 'Booked', people: b === current ? people : undefined, current: b === current,
        mine: String(b.user_id) === String(cfg().demoUserId),   // the booking form tells "yours" apart from "taken"
        startMin: (new Date(b.start_at) - c.dayStart) / 60000, endMin: (new Date(b.end_at) - c.dayStart) / 60000,
      })),
    };
  }

  function filters(c, slots, chosenFloor) {
    const first = c.rooms[slots[0]];
    const floor = chosenFloor || (first ? c.floorById[first.floor_id] : c.floors.find(f => f.is_default));
    return {
      buildings: c.buildings.map(b => ({ id: b.id, name: b.name, floors: c.floors.filter(f => f.building_id === b.id).map(f => f.number) })),
      defaultBuilding: floor && floor.building_id,
      defaultFloor: floor && floor.number,
    };
  }

  function floorInfo(c, rooms, slots) {
    const first = c.rooms[slots[0]];
    const floor = first ? c.floorById[first.floor_id] : {};
    const building = c.buildings.find(b => b.id === floor.building_id) || {};
    const present = rooms.filter(Boolean);
    return { building: building.name, name: `Floor ${floor.number}`, roomCount: present.length, freeCount: present.filter(v => v.status === 'free').length };
  }

  // nowMin: minutes from the start of the shown day (null when another day is shown)
  const dayInfo = c => {
    const nowMin = (Date.now() - c.dayStart) / 60000;
    return { nowMin: nowMin >= 0 && nowMin < 1440 ? nowMin : null, minGapMin: c.minGapMin, lockMin: c.lockMin, leadMin: c.leadMin };
  };

  const pickSelected = (rooms, id) => rooms.find(v => v && v.id === id) || rooms.find(v => v && v.status === 'ghost') || rooms.find(Boolean);

  // Timeline: every room of the chosen floor (building + floor from the URL, else config.defaultFloorId), sorted by id.
  function floorRooms(c, params) {
    const floor = c.floors.find(f => f.building_id === params.building && String(f.number) === String(params.floor))
      || c.floorById[cfg().defaultFloorId] || c.floors.find(f => f.is_default);
    const ids = Object.keys(c.rooms).filter(id => floor && c.rooms[id].floor_id === floor.id)
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    return { floor, ids };
  }

  async function roomsPage(page, params) {
    const c = await load(params.date || todayIso());
    // map and list have fixed designed rooms (config.roomSlots); the timeline builds its rows from the floor
    const chosen = page === 'timeline' ? floorRooms(c, params) : null;
    const slots = chosen ? chosen.ids : cfg().roomSlots[page] || [];
    const rooms = slots.map(id => roomView(c, id));
    const data = { filters: filters(c, slots, chosen && chosen.floor), now: { time: time(Date.now()) },
                   selected: pickSelected(rooms, params.room), day: dayInfo(c) };
    if (page === 'list') data.rows = rooms; else data.rooms = rooms;
    if (page !== 'timeline') data.floor = floorInfo(c, rooms, slots);
    return data;
  }

  // shortcut: local date of an instant in the browser's time zone (Austria), used for links and the booking form
  const localDate = d => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };

  async function bookingPage(params) {
    const date = params.date || todayIso();
    const c = await load(date);
    const v = roomView(c, params.room) || roomView(c, Object.keys(c.rooms)[0]);
    let editing;
    if (params.edit) {                                     // "Edit" from My bookings: prefill the current times
      const [b] = await rest(`bookings?select=id,start_at,end_at,title&id=eq.${enc(params.edit)}&user_id=eq.${enc(cfg().demoUserId)}`);
      if (b) editing = { id: b.id, start: time(b.start_at), end: time(b.end_at), title: b.title };
    }
    return {
      room: { id: v.id, type: v.type, status: v.status, statusLabel: v.statusLabel, people: v.people },
      form: { date: `${date === todayIso() ? 'Today, ' : ''}${day(at(date))}`, dateIso: date },
      timeline: { bookings: v.bookings },
      day: dayInfo(c),
      now: { time: time(Date.now()) },
      summary: { date: day(at(date)) },
      editing,
    };
  }

  async function myBookingsPage() {
    const user = cfg().demoUserId;
    const now = Date.now();
    const [mine, status, lockRow] = await Promise.all([
      rest(`bookings?select=id,room_id,title,start_at,end_at,status,ended_at&user_id=eq.${enc(user)}&order=start_at`),
      rest('v_room_status?select=room_id,status,people_count,releases_in_sec,empty_for_sec,noise_db,voice,noise_level,noise_scale,camera'),
      rest('settings?select=value&key=eq.edit_lock_min'),
    ]);
    const lockMin = lockRow[0] ? lockRow[0].value : 60;
    const st = Object.fromEntries(status.map(s => [s.room_id, s]));
    const active = mine.filter(b => b.status === 'active' && new Date(b.end_at) > now);
    const isToday = b => day(b.start_at) === day(now);
    const view = b => {
      const s = st[b.room_id] || {};
      const msToStart = new Date(b.start_at) - now;          // exact, not rounded: 30 s before start is "not started"
      const startsIn = Math.ceil(msToStart / 60000);
      return {
        // for the actions (my-bookings.js): which booking, has it started, may it still be changed (60+ min before start)
        id: b.id, started: msToStart <= 0, canChange: msToStart >= lockMin * 60000, lockMin, localDate: localDate(b.start_at),
        roomStatus: s.status, hasTitle: !!b.title, isToday: isToday(b),
        room: b.room_id, title: b.title || 'Your booking', time: span(b), date: day(b.start_at), durationMinutes: minutes(b.start_at, b.end_at),
        statusLabel: s.status === 'ghost' ? 'Ghost, empty' : s.status === 'free' ? 'Room free now' : LABEL[s.status] || s.status,
        releasesInMinutes: s.releases_in_sec != null ? Math.ceil(s.releases_in_sec / 60) : undefined,
        startsInMinutes: startsIn > 0 ? startsIn : undefined,
        people: s.people_count, emptyMinutes: s.empty_for_sec != null ? Math.floor(s.empty_for_sec / 60) : undefined,
        releasesIn: s.releases_in_sec != null ? mmss(s.releases_in_sec) : undefined,
        releasesAt: s.releases_in_sec != null ? now + s.releases_in_sec * 1000 : undefined,
        releaseTotalSec: s.releases_in_sec != null ? s.releases_in_sec + (s.empty_for_sec || 0) : undefined,
      };
    };
    const today = active.filter(isToday).map(view);
    const upcoming = active.filter(b => !isToday(b)).map(view);
    const RESULT = { cancelled: 'Cancelled by you', released: 'Released automatically: the room stayed empty', completed: 'Completed' };
    const history = mine.filter(b => b.status !== 'active').reverse().slice(0, 10).map(b => ({
      room: b.room_id, when: `${day(b.start_at)}, ${span(b)}`, status: b.status,
      result: b.status === 'completed' && b.ended_at && new Date(b.ended_at) < new Date(b.end_at)
        ? `Released by you at ${time(b.ended_at)}` : RESULT[b.status] || b.status,
    }));
    const sel = today[0] || upcoming[0];
    return {
      now: { date: day(now), time: time(now) },
      today, upcoming, upcomingCount: upcoming.length, history,
      selected: sel && { ...sel, statusLabel: LABEL[sel.roomStatus] || sel.statusLabel },
    };
  }

  window.LiveData = {
    rest, // Supabase REST call with the database's error message; also used by js/join.js
    async getPageData(page, params = {}) {
      if (page === 'booking') return bookingPage(params);
      if (page === 'my-bookings') return myBookingsPage();
      return roomsPage(page, params);
    },
    // booking: { room, date: 'YYYY-MM-DD', start: 'HH:MM', end: 'HH:MM', title? } -> saved booking row (with id)
    createBooking(b) {
      return rest('rpc/create_booking', {
        room_id: b.room, user_id: cfg().demoUserId, title: b.title || '',
        start_at: at(b.date, b.start).toISOString(), end_at: at(b.date, b.end).toISOString(),
      });
    },
    cancelBooking(b) {
      return rest('rpc/cancel_booking', { booking_id: b.id, user_id: cfg().demoUserId });
    },
    // { id, date, start, end } -> changed booking
    updateBooking(b) {
      return rest('rpc/update_booking', {
        booking_id: b.id, user_id: cfg().demoUserId,
        start_at: at(b.date, b.start).toISOString(), end_at: at(b.date, b.end).toISOString(),
      });
    },
    // leave early: ends an own booking that has started
    endBooking(b) {
      return rest('rpc/end_booking', { booking_id: b.id, user_id: cfg().demoUserId });
    },
  };
})();
