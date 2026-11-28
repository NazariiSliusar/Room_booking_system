# Booking rules
1. Booked and people present: room unavailable.
2. Booked and no people for 45+ min: booking released, room free.
3. Free and no people: room free.
- Minimum booking length: 45 min, slots on a 15 min grid.
- Booking must not leave a gap shorter than 30 min next to another booking (0 min, back to back, is fine).
- A booking must be made at least 30 min before it starts (`settings.min_lead_min`).
- Time changes (Edit) allowed only if start - now >= 60 min.
- Cancelling is allowed at any time.
