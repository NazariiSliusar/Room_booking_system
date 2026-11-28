// Booking page: "Confirm booking" saves the booking (Api.createBooking) and only then shows the confirmation toast.
// "Undo" cancels that booking and hides the toast. A failed save shows the error in the same place.
(function () {
  const $ = id => document.getElementById(id);
  const confirmBtn = $('cta-confirm-booking');
  const toast = $('booking-toast'), toastText = $('booking-toast-text'), toastIcon = $('booking-toast-icon'), undo = $('booking-undo');
  const start = $('booking-start'), end = $('booking-end');
  if (!confirmBtn || !toast) return;

  // "Session name": saved as bookings.title (timeline, list, My bookings, room screen). Empty = "Booked".
  const titleInput = $('booking-title'), summaryTitle = $('summary-title');
  const sessionTitle = () => (titleInput ? titleInput.value.trim() : '');
  const showTitle = () => { if (summaryTitle) summaryTitle.textContent = sessionTitle() || '—'; };
  if (titleInput) titleInput.addEventListener('input', showTitle);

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
    for (let m = s + 45; m <= 24 * 60; m += 15) ends.push(m);      // up to midnight (24:00 = 00:00 next day)
    end.innerHTML = ends.map(m => `<option value="${hhmm(m)}">${hhmm(m)}</option>`).join('');
    end.value = hhmm(ends.includes(s + 60) ? s + 60 : ends[0]);
  }
  let deadlineNote = null;                                 // the "change the time until …" line
  function updateSummary() {
    const s = toMin(start.value), e = toMin(end.value);
    setField('selection.time', `${start.value}–${end.value}`);
    setField('summary.time', `${start.value}–${end.value}`);
    setField('summary.durationMinutes', e - s);
    setField('validation.minutes', e - s);
    const lock = (window.App.data && window.App.data.day && window.App.data.day.lockMin) || 60;
    setField('summary.changeDeadline', s - lock >= 0 ? hhmm(s - lock) : `${hhmm(s - lock + 1440)} the day before`);
    // the change deadline already passed (a booking for today that starts within the lock time): say so
    const deadline = document.querySelector('[data-field="summary.changeDeadline"]');
    deadlineNote = deadlineNote || (deadline && deadline.closest('p'));
    const note = deadlineNote;
    if (note) {
      if (!note.dataset.original) note.dataset.original = note.innerHTML;
      const now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes();
      const today = (window.App.state.date || todayIso()) === todayIso();
      if (today && nowMin >= s - lock) {
        note.textContent = `Book at least 30 min ahead. This booking starts in less than ${lock} min, so its time can't be changed later; you can cancel at any time.`;
      } else if (!note.querySelector('[data-field="summary.changeDeadline"]')) {
        note.innerHTML = note.dataset.original;           // back to "change the time until …"
        setField('summary.changeDeadline', s - lock >= 0 ? hhmm(s - lock) : `${hhmm(s - lock + 1440)} the day before`);
      }
    }
  }
  // Start choices for the chosen day: from now (today) or from 07:00 (another day), on the 15-min grid.
  // Bookings must be made at least `leadMin` (settings.min_lead_min, 30) minutes before they start.
  const leadMin = () => (window.App.data && window.App.data.day && window.App.data.day.leadMin) || 30;
  function fillStarts() {
    const now = new Date();
    const isToday = (window.App.state.date || todayIso()) === todayIso();
    const first = isToday ? Math.ceil((now.getHours() * 60 + now.getMinutes() + leadMin()) / 15) * 15 : 0;
    const starts = [];
    for (let m = first; m <= 24 * 60 - 45; m += 15) starts.push(m);  // any time of day; at least 45 min before midnight
    const keep = start.value;                              // keep the chosen time when another day still has it
    start.innerHTML = starts.map(m => `<option value="${hhmm(m)}">${hhmm(m)}</option>`).join('');
    // First fill: booking.html?…&start=14:00&end=15:00 (from an availability alert) chooses that time.
    const want = window.App.state, isTime = t => /^\d\d:\d\d$/.test(t || '');
    const fromLink = !fillStarts.done && !want.edit;
    fillStarts.done = true;
    const pick = fromLink && isTime(want.start) ? want.start : keep;
    if (starts.some(m => hhmm(m) === pick)) start.value = pick;
    confirmBtn.disabled = !starts.length;
    confirmBtn.title = starts.length ? '' : `No more slots today (book at least ${leadMin()} min ahead). Choose another day.`;
    if (starts.length) {
      fillEnds();
      if (fromLink && isTime(want.end) && [...end.options].some(o => o.value === want.end)) end.value = want.end;
      updateSummary();
    }
  }
  if (!window.APP_CONFIG.useStubs && start && end) {
    fillStarts();
    // once the settings are loaded, refill in case the lead time differs from the default
    let refilled = false;
    window.App.afterRender.push(data => {
      if (refilled || editId) return;
      refilled = true;
      if (data.day && data.day.leadMin && data.day.leadMin !== 30) fillStarts();
    });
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
    // Open the browser's calendar on any click on the box (and Enter / Space on the focused field).
    const openPicker = e => {
      e.preventDefault();
      if (dateInput.showPicker) {
        try { dateInput.showPicker(); return; } catch (_) { /* not allowed here: fall through */ }
      }
      dateInput.style.pointerEvents = 'auto';              // very old browsers: let the field take the click
      dateInput.focus();
      dateInput.click();
    };
    if (box) box.addEventListener('click', openPicker);
    dateInput.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') openPicker(e); });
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

  // ---- Is the chosen time taken? (js/alerts.js: "Notify me when this time is free") ----
  // Checked here against the bookings on the page (refreshed every 5 s) for a quick answer; the database checks again on Confirm.
  const slotCheck = $('slot-check'), slotCheckText = $('slot-check-text');
  const taken = $('slot-taken'), takenIcon = $('slot-taken-icon'), takenTitle = $('slot-taken-title'), takenText = $('slot-taken-text');
  const notifyBtn = $('slot-notify'), notifyDone = $('slot-notify-done');
  const isEdit = !!window.App.state.edit;                  // edit mode: own booking is on the timeline, no check
  const alertId = Number(window.App.state.alert) || null;   // opened from an availability alert
  const watched = new Set();
  let lostRace = false;
  let bookedSel = null;                                     // the slot this page just booked: it is yours, not "taken"
  const selection = () => `${window.App.state.date || todayIso()} ${start.value}-${end.value}`;

  function slotProblem(data) {
    const bookings = (data && data.timeline && data.timeline.bookings) || [];
    const gap = (data && data.day && data.day.minGapMin) || 30;
    const s = toMin(start.value), e = toMin(end.value);
    const overlap = bookings.filter(b => b.startMin < e && b.endMin > s);
    if (overlap.length) return overlap.every(b => b.mine) ? 'mine' : 'booked';
    const near = bookings.filter(b => (s - b.endMin > 0 && s - b.endMin < gap) || (b.startMin - e > 0 && b.startMin - e < gap));
    if (near.length) return near.every(b => b.mine) ? 'gap-mine' : 'gap';
    return null;
  }
  function setCheck(ok, text) {
    slotCheck.className = `flex items-center gap-2 text-xs font-semibold ${ok ? 'text-status-free' : 'text-status-occupied'}`;
    slotCheck.firstElementChild.setAttribute('icon', ok ? 'lucide:check-circle' : 'lucide:x-circle');
    slotCheckText.textContent = text;
  }
  function showTaken(kind, title, text) {
    const ok = kind === 'ok';
    taken.className = `mt-6 border rounded-md p-4 flex items-start gap-3 ${ok ? 'bg-green-50 border-status-free/30' : 'bg-red-50 border-status-occupied/30'}`;
    takenIcon.setAttribute('icon', ok ? 'lucide:bell-ring' : 'lucide:calendar-x');
    takenIcon.className = `text-lg mt-0.5 ${ok ? 'text-status-free' : 'text-status-occupied'}`;
    takenTitle.textContent = title;
    takenText.textContent = text;
    const canWatch = !ok && !!window.Alerts;
    notifyBtn.style.display = canWatch && !watched.has(selection()) ? '' : 'none';
    notifyDone.style.display = canWatch && watched.has(selection()) ? '' : 'none';
    taken.style.display = '';
  }
  function checkSlot() {
    if (!slotCheck || !taken || isEdit || window.APP_CONFIG.useStubs || !window.App.data || !start.value || !end.value) return;
    const minutes = toMin(end.value) - toMin(start.value);
    if (bookedSel && bookedSel === selection()) {         // our own new booking is now on the timeline: not a conflict
      setCheck(true, `Booked for you: ${minutes} min`);
      confirmBtn.disabled = true;
      taken.style.display = 'none';
      return;
    }
    const problem = slotProblem(window.App.data);
    if (!problem) {
      setCheck(true, `Slot is valid: ${minutes} min, no short gaps`);
      confirmBtn.disabled = false;
      if (alertId && !lostRace) showTaken('ok', 'Good news: this time is still free', 'Nothing is booked for you yet. Confirm the booking to get it.');
      else taken.style.display = 'none';
      return;
    }
    const gapMin = (window.App.data.day && window.App.data.day.minGapMin) || 30;
    if (problem === 'mine') {                              // your own booking: nothing to wait for, no alert offered
      setCheck(false, 'Not available: this is already your booking');
      confirmBtn.disabled = true;
      showTaken('taken', 'You already booked this time', 'Change or cancel it in My bookings, or choose another time.');
      notifyBtn.style.display = 'none';
      notifyDone.style.display = 'none';
      return;
    }
    setCheck(false, problem === 'booked' ? 'Not available: already booked' : `Not available: leaves a gap under ${gapMin} min`);
    confirmBtn.disabled = true;
    const raced = alertId || lostRace;
    showTaken('taken',
      raced ? 'Someone booked this time before you' : problem === 'booked' ? 'This time is already booked' : 'This time is too close to another booking',
      (raced ? 'It was free for a moment, but it is taken again. ' : '') +
      (problem === 'booked' ? 'Choose another time, or get one notification when this time can be booked again.'
       : problem === 'gap-mine' ? `Bookings need ${gapMin} min between them, also next to your own booking. Choose another time.`
                            : `Bookings need ${gapMin} min between them. Choose another time, or get notified if the booking next to it goes away.`));
    if (problem === 'gap-mine') { notifyBtn.style.display = 'none'; notifyDone.style.display = 'none'; }   // it is your own booking next to it
  }
  if (start && end && !isEdit) {
    start.addEventListener('change', () => setTimeout(checkSlot));   // after fillEnds() refilled the end times
    end.addEventListener('change', checkSlot);
    window.App.afterRender.push(checkSlot);
  }
  // "Notify me" asks where to send the email first (dialog in booking.html), then turns the alert on.
  const dialog = $('notify-dialog'), emailInput = $('notify-email'), emailError = $('notify-email-error');
  const okBtn = $('notify-dialog-ok'), notifyEmail = $('slot-notify-email');
  const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
  const lastEmail = () => { try { return localStorage.getItem('alertEmail') || ''; } catch { return ''; } };
  if (notifyBtn && dialog) notifyBtn.addEventListener('click', () => {
    const room = (window.App.data && window.App.data.room && window.App.data.room.id) || window.App.state.room;
    $('notify-dialog-slot').textContent = `${room}, ${start.value}–${end.value}`;
    emailInput.value = emailInput.value || lastEmail();
    emailError.textContent = '';
    dialog.showModal();
    emailInput.focus();
  });
  if (dialog) {
    $('notify-dialog-cancel').addEventListener('click', () => dialog.close());
    emailInput.addEventListener('input', () => { emailError.textContent = ''; });
    $('notify-form').addEventListener('submit', async e => {
      e.preventDefault();
      const email = emailInput.value.trim();
      if (!EMAIL.test(email)) { emailError.textContent = 'Enter a valid email address, e.g. name@edu.aau.at.'; emailInput.focus(); return; }
      const room = (window.App.data && window.App.data.room && window.App.data.room.id) || window.App.state.room;
      const sel = selection();
      okBtn.disabled = true;
      try {
        await window.Alerts.watch({ room, date: window.App.state.date || todayIso(), start: start.value, end: end.value, email });
        try { localStorage.setItem('alertEmail', email); } catch { /* storage blocked: ask again next time */ }
        if (notifyEmail) notifyEmail.textContent = email;
        watched.add(sel);
        dialog.close();
        checkSlot();
      } catch (err) {
        console.error('Alert failed:', err);
        if (/valid email/i.test(err.message)) { emailError.textContent = `${err.message}.`; return; }
        dialog.close();
        if (/free now/i.test(err.message)) await window.App.load();   // freed meanwhile: the form shows it as bookable
        takenText.textContent = `${err.message}.`;
      } finally {
        okBtn.disabled = false;
      }
    });
  }
  if (alertId && window.Alerts) window.Alerts.read(alertId).catch(err => console.error('Alerts:', err));   // opened = seen

  // Pop-up notification (top-right). Success hides itself after 8 s (Undo stays possible in My bookings);
  // errors stay until closed. Hovering pauses the auto-hide.
  const toastTitle = $('booking-toast-title'), toastLink = $('booking-toast-link'), toastClose = $('booking-toast-close');
  let toastTimer = null;
  const TOAST_MS = 8000;
  function hideToast() { clearTimeout(toastTimer); toast.style.display = 'none'; toast.classList.remove('is-timing'); }
  function showToast(ok, text, title) {
    clearTimeout(toastTimer);
    if (toastTitle) toastTitle.textContent = title || (ok ? 'Booked' : 'Not saved');
    toastText.textContent = text;
    toastIcon.setAttribute('icon', ok ? 'lucide:check-circle' : 'lucide:alert-circle');
    toastIcon.classList.toggle('text-status-free', ok);
    toastIcon.classList.toggle('text-status-occupied', !ok);
    undo.style.display = ok ? '' : 'none';
    if (toastLink) toastLink.style.display = ok ? '' : 'none';
    toast.classList.toggle('is-error', !ok);
    toast.classList.remove('is-timing');
    toast.style.display = 'none';
    void toast.offsetWidth;                                  // restart the slide-in animation
    toast.style.display = '';
    if (ok) {
      toast.style.setProperty('--toast-ms', `${TOAST_MS}ms`);
      toast.classList.add('is-timing');
      toastTimer = setTimeout(hideToast, TOAST_MS);
    }
  }
  if (toastClose) toastClose.addEventListener('click', hideToast);
  toast.addEventListener('mouseenter', () => { if (toast.classList.contains('is-timing')) { clearTimeout(toastTimer); toast.querySelector('.booking-toast-timer').style.animationPlayState = 'paused'; } });
  toast.addEventListener('mouseleave', () => { if (toast.classList.contains('is-timing')) { toast.querySelector('.booking-toast-timer').style.animationPlayState = ''; toastTimer = setTimeout(hideToast, 3000); } });

  // Edit mode (booking.html?room=…&date=…&edit=<booking id>, opened from My bookings): same form, saves a change.
  const editId = window.App.state.edit;
  if (editId) {
    confirmBtn.textContent = 'Save changes';
    const joinChoice = $('join-choice');
    if (joinChoice) joinChoice.style.display = 'none';     // "Who can join?" is chosen once, when booking
    if (titleInput) {                                      // the name is chosen once too (update_booking changes only the time)
      titleInput.readOnly = true;
      titleInput.classList.add('text-text-secondary');
      titleInput.placeholder = '';
    }
    let prefilled = false;
    window.App.afterRender.push(data => {
      if (prefilled || !data.editing || window.APP_CONFIG.useStubs) return;
      prefilled = true;
      if (titleInput) { titleInput.value = data.editing.title || ''; showTitle(); }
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
    const booking = { room, date: window.App.state.date || todayIso(), start: optionText(start), end: optionText(end), title: sessionTitle() };
    confirmBtn.disabled = true;
    let joinNote = '';
    try {
      if (editId) {
        await window.Api.updateBooking({ ...booking, id: editId });
        showToast(true, `${booking.room} · ${booking.start}–${booking.end}`, 'Booking changed');
        undo.style.display = 'none';                       // nothing to undo for a change; edit again instead
      } else {
        saved = await window.Api.createBooking(booking);
        bookedSel = selection();
        // "Who can join?": the booking is private by default; open it only when the booker chose so (js/join.js).
        const openChoice = document.querySelector('input[name="join-choice"][value="open"]');
        if (window.Join && openChoice && openChoice.checked) {
          try { await window.Join.setBookingOpen(saved, true); }
          catch (err) { console.error('Could not open the booking for join requests:', err); joinNote = ' Join requests could not be turned on.'; }
        }
        // Undo = cancel, which is allowed at any time.
        showToast(true, `${booking.title ? `"${booking.title}" · ` : ''}${booking.room} · ${booking.date === todayIso() ? 'Today' : new Date(`${booking.date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} ${booking.start}–${booking.end}` + joinNote, 'Room booked');
      }
    } catch (err) {
      console.error('Booking failed:', err);
      const gapMin = (window.App.data && window.App.data.day && window.App.data.day.minGapMin) || 30;
      if (/gap shorter/i.test(err.message)) {               // too close to another booking: not a race, say the rule
        showToast(false, `Booking not saved: it would leave less than ${gapMin} min to another booking in ${booking.room}. Choose another time.`);
        await window.App.load();
      } else if (!editId && /already booked/i.test(err.message)) {   // someone was faster: say so, offer the alert
        lostRace = true;
        showToast(false, `Booking not saved: someone else booked ${booking.room} at this time just before you.`);
        undo.style.display = 'none';
        await window.App.load();                           // shows their booking and the "Notify me" button
      } else {
        showToast(false, `Booking not saved: ${err.message}. Check the time and try again.`);
      }
    } finally {
      confirmBtn.disabled = false;
      checkSlot();
    }
  });

  undo.addEventListener('click', async () => {
    if (!saved) return;
    undo.disabled = true;
    try {
      await window.Api.cancelBooking(saved);
      saved = null;
      bookedSel = null;
      toast.style.display = 'none';
      await window.App.load();
    } catch (err) {
      console.error('Undo failed:', err);
      showToast(false, `Booking was not cancelled: ${err.message}. Cancel it in My bookings.`);
    } finally {
      undo.disabled = false;
    }
  });
})();
