-- Moving a capsule's date left the "already sent" stamps behind, so the new date
-- got no reminders. Installed apps send every date on every save, so only a
-- real change counts.

create or replace function public._rearm_capsule_reminders()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.unlock_at is distinct from old.unlock_at then
    -- Large groups keep the 1d and 10m stamps set: they are off on purpose.
    if not public.group_is_large(new.group_id) then
      if new.unlock_at > now() + interval '1 day' then
        new.unlock_reminder_1d_sent_at := null;
      end if;
      if new.unlock_at > now() + interval '10 minutes' then
        new.unlock_reminder_10m_sent_at := null;
      end if;
    end if;
    if new.unlock_at > now() + interval '1 hour' then
      new.unlock_reminder_1h_sent_at := null;
    end if;
  end if;
  if new.contribution_start_at is distinct from old.contribution_start_at
     and new.contribution_start_at > now() then
    new.contribution_start_notified_at := null;
  end if;
  return new;
end $$;

drop trigger if exists rearm_capsule_reminders on public.capsules;
create trigger rearm_capsule_reminders
  before update on public.capsules
  for each row when (new.status = 'active')
  execute function public._rearm_capsule_reminders();

-- The members' upload nudges count down to the upload deadline.
create or replace function public._rearm_contribution_nudges()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_deadline timestamptz := coalesce(new.contribution_lock_at,
    case when new.unlock_mode in ('time', 'both') then new.unlock_at end);
  v_7d boolean;
  v_3d boolean;
  v_1d boolean;
  v_large boolean;
begin
  if v_deadline is not distinct from coalesce(old.contribution_lock_at,
       case when old.unlock_mode in ('time', 'both') then old.unlock_at end) then
    return null;
  end if;

  -- Stamps that large groups and weekly scheduled capsules set on purpose stay.
  v_large := public.group_is_large(new.group_id);
  v_7d := v_deadline > now() + interval '7 days' and not v_large
    and not (new.from_schedule and exists (
      select 1 from public.groups where id = new.group_id and recurrence_interval = 'weekly'));
  v_3d := v_deadline > now() + interval '3 days' and not v_large;
  v_1d := v_deadline > now() + interval '1 day';

  update public.capsule_members
     set contribution_nudge_7d_sent_at = case when v_7d then null else contribution_nudge_7d_sent_at end,
         contribution_nudge_3d_sent_at = case when v_3d then null else contribution_nudge_3d_sent_at end,
         contribution_nudge_1d_sent_at = case when v_1d then null else contribution_nudge_1d_sent_at end
   where capsule_id = new.id
     and ((v_7d and contribution_nudge_7d_sent_at is not null)
       or (v_3d and contribution_nudge_3d_sent_at is not null)
       or (v_1d and contribution_nudge_1d_sent_at is not null));
  return null;
end $$;

drop trigger if exists rearm_contribution_nudges on public.capsules;
create trigger rearm_contribution_nudges
  after update on public.capsules
  for each row when (new.status = 'active')
  execute function public._rearm_contribution_nudges();

revoke all on function public._rearm_capsule_reminders() from public, anon, authenticated, service_role;
revoke all on function public._rearm_contribution_nudges() from public, anon, authenticated, service_role;
