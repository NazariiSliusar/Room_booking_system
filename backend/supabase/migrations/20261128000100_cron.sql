-- Background jobs (Supabase has pg_cron; enable it under Database -> Extensions if this fails on the cloud project).
-- Kept in a separate migration because the PGlite test database has no pg_cron; the tests call the jobs directly.

create extension if not exists pg_cron;

-- warn / release empty bookings / complete finished ones, every 15 seconds
select cron.schedule('booking-jobs', '15 seconds', $$ select public.run_booking_jobs() $$);

-- delete raw board messages older than settings.events_retention_days, every night at 03:00 UTC
select cron.schedule('purge-old-events', '0 3 * * *', $$ select public.purge_old_events() $$);
