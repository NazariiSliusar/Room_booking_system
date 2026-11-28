// Data source for the pages: stub data or the Supabase database (js/live-data.js), chosen in config.js.
// params: the page's URL state (building, floor, capacity, date, room).
window.Api = {
  async getPageData(page, params = {}) {
    if (window.APP_CONFIG.useStubs) return stubFor(page, params); // stubs ignore filters except capacity, applied on the page
    return window.LiveData.getPageData(page, params);
  },

  // { room, date: "YYYY-MM-DD", start: "HH:MM", end: "HH:MM" } -> the saved booking (with its id).
  // The database rejects bookings that break the rules; its message is shown to the user.
  async createBooking(booking) {
    if (window.APP_CONFIG.useStubs) return { id: '-1', ...booking };
    return window.LiveData.createBooking(booking);
  },

  // Cancels a booking returned by createBooking (used by "Undo" and "Cancel").
  async cancelBooking(booking) {
    if (window.APP_CONFIG.useStubs) return;
    await window.LiveData.cancelBooking(booking);
  },

  // { id, date, start, end } -> changed booking ("Edit" -> "Save changes").
  async updateBooking(booking) {
    if (window.APP_CONFIG.useStubs) return booking;
    return window.LiveData.updateBooking(booking);
  },

  // Ends an own booking that has started ("Release room now").
  async endBooking(booking) {
    if (window.APP_CONFIG.useStubs) return;
    await window.LiveData.endBooking(booking);
  },
};

// Stub mode only: the booking page shows the room passed as ?room=<id>, the way the backend will.
// Type, status and people are taken from that room in the other pages' stubs when it is found there.
function stubFor(page, params) {
  const stub = window.STUB_DATA[page];
  if (page !== 'booking' || !params.room) return stub;

  const data = JSON.parse(JSON.stringify(stub));
  const all = window.STUB_DATA;
  const rooms = [...(all.timeline?.rooms || []), ...(all.map?.rooms || []), ...(all.list?.rows || [])];
  const found = rooms.find(r => (r.id ?? r.room) === params.room) || {};
  data.room = { ...data.room, id: params.room, ...pickDefined(found, ['type', 'statusLabel', 'people']) };
  return data;
}

function pickDefined(obj, keys) {
  const out = {};
  for (const k of keys) if (obj[k] != null) out[k] = obj[k];
  return out;
}
