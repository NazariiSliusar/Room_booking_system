# Simulator

The simulated sensors live with the board code in
[`firmware/person-count`](../firmware/person-count): `build/cp_sim` runs the same C
logic as the board, and the bridge sends its output to the database (`rpc/ingest_board`).

```bash
cd firmware/person-count
make                                    # builds build/cp_sim, runs nothing
export SUPABASE_KEY='sb_publishable_...' # the public key from app/js/config.js
URL=https://<project>.supabase.co

# one sensor you control by hand: type ROOM Z-3-03, then SIM 1 / SIM 0
./build/cp_sim | python3 bridge/cp_bridge.py --supabase $URL

# every room at once, people arrive and leave at random (skip the real board's room)
python3 bridge/fleet_sim.py --supabase $URL --exclude Z-3-04a | python3 bridge/cp_bridge.py --supabase $URL
```

Simulated data drives real bookings (the database can't tell it from a board):
details in [`firmware/person-count/docs/SUPABASE.md`](../firmware/person-count/docs/SUPABASE.md).
