// App configuration.
window.APP_CONFIG = {
  // true: show stub data from stub-data.js (negative numbers, "-" prefixed text). false: live data from Supabase.
  useStubs: false,

  // Supabase project (see docs/database.md).
  supabaseUrl: 'https://rymdfyoyeizpxgaxywjl.supabase.co',
  // Paste the "anon public" / publishable key from Project Settings -> API. It is public by design (tables are protected by RLS).
  // Never put the service_role / secret key or the database password here.
  supabaseAnonKey: 'sb_publishable_XmAOA9Jd_MmQvCQhopkxaw_OPVQPFQl',

  // How often to reload page data in live mode, in ms (0 = load once).
  refreshMs: 5000,

  // No login yet: bookings are made and listed as this demo user (users.id in the database).
  demoUserId: 1,

  // Floor the timeline shows first (floors.id). Same floor as the map, so both show the same rooms.
  defaultFloorId: 'Z.3',

  // Map and list have fixed designed rooms: which database room fills which one, in page order.
  // (The timeline builds one row per room of the chosen floor.)
  roomSlots: {
    map: ['Z.3.04c', 'Z.3.04b', 'Z.3.04d', 'Z.3.04a', 'Z.3.02b', 'Z.3.03', 'Z.3.01c', 'Z.3.01a', 'Z.3.01b', 'Z.3.LS'],
    list: ['Z.3.03', 'Z.3.04b', 'Z.3.01a', 'Z.3.LS', 'Z.3.04d', 'Z.3.01b', 'Z.3.04c', 'Z.3.04a', 'Z.3.01c', 'Z.3.02b'],
  },

  // Choices in the "capacity" filter (minimum seats). 0 = any capacity.
  capacityOptions: [0, 2, 4, 6, 8, 12, 20],
};
