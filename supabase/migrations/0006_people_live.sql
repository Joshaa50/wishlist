-- Run once the backend that knows about people is live.
-- From here on, saving something without saying whose it is fails, instead of landing on the first list.
alter table wl_items alter column person drop default;
alter table wl_subs alter column person drop default;
-- An older copy of the backend would show every list to the first code. With no hash here it lets nobody in.
update wl_config set value = 'null' where key = 'access_hash';
-- Longer lists may not fit in one run, so two more follow. Each skips what was just checked.
select cron.alter_job(jobid, schedule := '26,36,46 8,19 * * *') from cron.job where jobname = 'wishlist-daily';
