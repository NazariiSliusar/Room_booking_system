// Booking page: "Confirm booking" saves the booking (Api.createBooking) and only then shows the confirmation toast.
// "Undo" cancels that booking and hides the toast. A failed save shows the error in the same place.
(function () {
  const $ = id => document.getElementById(id);
  const confirmBtn = $('cta-confirm-booking');
  const toast = $('booking-toast'), toastText = $('booking-toast-text'), toastIcon = $('booking-toast-icon'), undo = $('booking-undo');
  const start = $('booking-start'), end = $('booking-end');
  if (!confirmBtn || !toast) return;

  let saved = null;
  const optionText = sel => (sel && sel.selectedOptions[0] ? sel.selectedOptions[0].textContent.trim() : '');
  const todayIso = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };

  // Live mode: start/end choices on the 15-min grid for the chosen day, and the summary that follows them.
  // (Stub mode keeps the designed options.) The database still checks every rule on "Confirm booking".
  const pad = n => String(n).padStart(2, '0');
  const hhmm = m => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const setField = (path, value) => document.querySelectorAll(`[data-field="${path}"]`).forEach(el => { el.textContent = value; });

  function fillEnds() {
    const s = toMin(start.value);
    const ends = [];
    for (let m = s + 45; m <= 23 * 60 + 45; m += 15) ends.push(m);  // no upper limit: the database has none either
    end.innerHTML = ends.map(m => `<option value="${hhmm(m)}">${hhmm(m)}</option>`).join('');
    end.value = hhmm(ends.includes(s + 60) ? s + 60 : ends[0]);
  }
  function updateSummary() {
    const s = toMin(start.value), e = toMin(end.value);
    setField('selection.time', `${start.value}–${end.value}`);
    setField('summary.time', `${start.value}–${end.value}`);
    setField('summary.durationMinutes', e - s);
    setField('validation.minutes', e - s);
    setField('summary.changeDeadline', hhmm(Math.max(s - 60, 0)));
  }
  // Start choices for the chosen day: from now (today) or from 07:00 (another day), on the 15-min grid.
  function fillStarts() {
    const now = new Date();
    const isToday = (window.App.state.date || todayIso()) === todayIso();
    const first = isToday ? Math.ceil((now.getHours() * 60 + now.getMinutes()) / 15) * 15 : 0;
    const starts = [];
    for (let m = Math.max(first, 7 * 60); m <= 22 * 60; m += 15) starts.push(m);
    const keep = start.value;                              // keep the chosen time when another day still has it
    start.innerHTML = starts.map(m => `<option value="${hhmm(m)}">${hhmm(m)}</option>`).join('');
    if (starts.some(m => hhmm(m) === keep)) start.value = keep;
    confirmBtn.disabled = !starts.length;
    confirmBtn.title = starts.length ? '' : 'No more slots today. Choose another day.';
    if (starts.length) { fillEnds(); updateSummary(); }
  }
  if (!window.APP_CONFIG.useStubs && start && end) {
    fillStarts();
    start.addEventListener('change', () => { fillEnds(); updateSummary(); });
    end.addEventListener('change', updateSummary);
  }

  // Date: the box opens the date picker; a new day reloads the page data, so the timeline preview
  // shows that day's bookings, and the URL keeps the day (reload / share keeps it).
  const dateInput = $('booking-date');
  if (dateInput) {
    dateInput.min = todayIso();                            // bookings can't start in the past
    dateInput.value = window.App.state.date || todayIso();
    const box = $('booking-date-box');
    if (box) box.addEventListener('click', e => {
      if (e.target !== dateInput && dateInput.showPicker) { e.preventDefault(); try { dateInput.showPicker(); } catch (_) {} }
    });
    dateInput.addEventListener('change', () => {
      const d = dateInput.value;
      if (!d || d < todayIso()) { dateInput.value = window.App.state.date || todayIso(); return; }
      window.App.state.date = d;
      const q = new URLSearchParams(location.search);
      q.set('date', d);
      history.replaceState(null, '', `${location.pathname}?${q}`);
      if (!window.APP_CONFIG.useStubs) fillStarts();
      setField('summary.date', new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }));
      window.App.load();                                   // new day's bookings -> timeline preview (live-view.js)
    });
  }

  // Room status badge: colour and icon follow the status (it was always green).
  const BADGE = {
    free: ['lucide:check-circle', 'bg-green-50 text-status-free border-status-free/20'],
    reserved: ['lucide:calendar-clock', 'bg-status-reserved/10 text-[#553C9E] border-status-reserved/30'],
    occupied: ['lucide:users', 'bg-status-occupied/10 text-[#B53535] border-status-occupied/30'],
    ghost: ['lucide:hourglass', 'bg-status-ghost/15 text-[#8A6400] border-status-ghost/40'],
    offline: ['lucide:wifi-off', 'bg-[#EEF1F5] text-text-secondary border-[#8A94A3]/40'],
  };
  window.App.afterRender.push(data => {
    const badge = $('booking-room-status');
    const b = data.room && BADGE[data.room.status];
    if (!badge || !b) return;
    badge.className = `flex items-center gap-2 px-2.5 py-1 border rounded-sm font-semibold text-xs ${b[1]}`;
    const i = badge.querySelector('iconify-icon');
    if (i) i.setAttribute('icon', b[0]);
  });

  function showToast(ok, text) {
    toastText.textContent = text;
    toastIcon.setAttribute('icon', ok ? 'lucide:check-circle' : 'lucide:alert-circle');
    toastIcon.classList.toggle('text-status-free', ok);
    toastIcon.classList.toggle('text-status-occupied', !ok);
    undo.style.display = ok ? '' : 'none';
    toast.style.display = '';
  }

  // Edit mode (booking.html?room=…&date=…&edit=<booking id>, opened from My bookings): same form, saves a change.
  const editId = window.App.state.edit;
  if (editId) {
    confirmBtn.textContent = 'Save changes';
    const joinChoice = $('join-choice');
    if (joinChoice) joinChoice.style.display = 'none';     // "Who can join?" is chosen once, when booking
    let prefilled = false;
    window.App.afterRender.push(data => {
      if (prefilled || !data.editing || window.APP_CONFIG.useStubs) return;
      prefilled = true;
      const ensure = (sel, v) => { if (![...sel.options].some(o => o.value === v)) sel.add(new Option(v, v), 0); sel.value = v; };
      ensure(start, data.editing.start);
      fillEnds();
      ensure(end, data.editing.end);
      updateSummary();
      end.dispatchEvent(new Event('change'));             // live-view.js moves "Your booking" to these times
    });
  }

  confirmBtn.addEventListener('click', async () => {
    const room = (window.App.data && window.App.data.room && window.App.data.room.id) || window.App.state.room;
    const booking = { room, date: window.App.state.date || todayIso(), start: optionText(start), end: optionText(end) };
    confirmBtn.disabled = true;
    let joinNote = '';
    try {
      if (editId) {
        await window.Api.updateBooking({ ...booking, id: editId });
        showToast(true, `Booking changed: ${booking.room}, ${booking.start}–${booking.end}`);
        undo.style.display = 'none';                       // nothing to undo for a change; edit again instead
      } else {
        saved = await window.Api.createBooking(booking);
        // "Who can join?": the booking is private by default; open it only when the booker chose so (js/join.js).
        const openChoice = document.querySelector('input[name="join-choice"][value="open"]');
        if (window.Join && openChoice && openChoice.checked) {
          try { await window.Join.setBookingOpen(saved, true); }
          catch (err) { console.error('Could not open the booking for join requests:', err); joinNote = ' Join requests could not be turned on.'; }
        }
        // Undo = cancel, and the database allows that only 60+ min before start. Offer it only when it can work.
        const lockMin = window.App.data && window.App.data.day && window.App.data.day.lockMin;
        const minToStart = (new Date(`${booking.date}T${booking.start}:00`) - Date.now()) / 60000;
        const canUndo = !lockMin || Number.isNaN(minToStart) || minToStart >= lockMin;  // stubs: no lock info, keep Undo
        showToast(true, (canUndo
          ? `Booking confirmed: ${booking.room}, ${booking.start}–${booking.end}`
          : `Booking confirmed: ${booking.room}, ${booking.start}–${booking.end}. It starts in less than ${lockMin} min, so it can no longer be cancelled.`) + joinNote);
        if (!canUndo) { undo.style.display = 'none'; saved = null; }
      }
    } catch (err) {
      console.error('Booking failed:', err);
      showToast(false, `Booking not saved: ${err.message}. Check the time and try again.`);
    } finally {
      confirmBtn.disabled = false;
    }
  });

  undo.addEventListener('click', async () => {
    if (!saved) return;
    undo.disabled = true;
    try {
      await window.Api.cancelBooking(saved);
      saved = null;
      toast.style.display = 'none';
    } catch (err) {
      console.error('Undo failed:', err);
      showToast(false, `Booking was not cancelled: ${err.message}. Cancel it in My bookings.`);
    } finally {
      undo.disabled = false;
    }
  });
})();
