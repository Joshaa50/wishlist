-- The evening check runs an hour after the daily search for codes and sales, so its alerts go out the same day.
select cron.alter_job(jobid, schedule := '26 8,19 * * *') from cron.job where jobname = 'wishlist-daily';
