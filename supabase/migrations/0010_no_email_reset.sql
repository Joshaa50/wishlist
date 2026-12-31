-- Josh chose to keep the backup code as the only way to reset a password. No email was ever saved.
drop table wl_mail;
alter table wl_people drop column email;
