-- Apply only AFTER the new create-group-capsules function is deployed.
-- The cron also calls it when a reminder is due, not only when a group's date is.
-- Command otherwise as in 20260717190000.

select cron.unschedule('create-group-capsules');

select cron.schedule(
  'create-group-capsules',
  '* * * * *',
  $$
    select net.http_post(
      url := 'https://ezxxvvmesegegkdeniri.supabase.co/functions/v1/create-group-capsules',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (
          select decrypted_secret
            from vault.decrypted_secrets
           where name = 'cron_unlock_capsules_secret'
        )
      ),
      body := '{}'::jsonb
    )
    where exists (
      select 1 from public.groups
       where next_capsule_at <= now()
         and recurrence_paused_at is null
    )
    or exists (select 1 from public._groups_due_for_reminder());
  $$
);
