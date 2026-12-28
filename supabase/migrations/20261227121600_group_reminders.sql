-- Group "opens soon" reminders, claimed in batches. Additive: the deployed
-- function keeps working. 20261227121900 makes the cron call for them.

-- No collecting capsule (lapsed Pro, or deleted) means nothing to add photos to.
create or replace function public._groups_due_for_reminder()
returns setof uuid
language sql stable set search_path = ''
as $$
  select g.id from public.groups g
   where g.recurrence_interval <> 'manual'
     and g.recurrence_paused_at is null
     and g.reminder_lead_hours is not null
     and g.next_reminder_sent_at is null
     and g.next_capsule_at > now()
     and g.next_capsule_at <= now() + make_interval(hours => g.reminder_lead_hours)
     and public._group_collecting_capsule(g.id) is not null;
$$;

-- A large group gets no early reminder; it is stamped and returned without members.
create or replace function public.claim_group_reminders(p_max_groups int default 100, p_max_recipients int default 500)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_result jsonb;
begin
  with locked as materialized (
    select g.id, g.next_capsule_at from public.groups g
     where g.id in (select public._groups_due_for_reminder())
       and g.next_reminder_sent_at is null
     order by g.next_capsule_at, g.id
     limit p_max_groups
     for no key update of g skip locked
  ), checked as (
    select l.id, l.next_capsule_at, public.group_is_large(l.id) as large from locked l
  ), sized as (
    select c.id, c.large, coalesce(sum(n.members) over (
             order by c.next_capsule_at, c.id rows between unbounded preceding and 1 preceding), 0) as before
      from checked c
     cross join lateral (select count(*) as members from public.group_members m
                          where m.group_id = c.id and not c.large) n
  ), stamped as (
    update public.groups g set next_reminder_sent_at = now()
      from sized s
     where g.id = s.id and s.before < p_max_recipients
    returning g.id, g.name, s.large
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'group_id', s.id, 'name', s.name,
      'members', (
        select coalesce(jsonb_agg(jsonb_build_object('user_id', m.user_id, 'token', u.push_token)), '[]')
          from public.group_members m
          join public.users u on u.id = m.user_id
         where m.group_id = s.id and not s.large
      ))), '[]')
    into v_result
    from stamped s;

  insert into public.notifications (user_id, group_id, type, pushed_at)
  select m.user_id, m.group_id, 'group_capsule_upcoming', now()
    from jsonb_array_elements(v_result) r
   cross join lateral jsonb_array_elements(r -> 'members') e
    join public.group_members m
      on m.group_id = (r ->> 'group_id')::uuid and m.user_id = (e ->> 'user_id')::uuid;

  return v_result;
end $$;

revoke all on function public._groups_due_for_reminder() from public, anon, authenticated, service_role;
revoke all on function public.claim_group_reminders(int, int) from public, anon, authenticated;
grant execute on function public.claim_group_reminders(int, int) to service_role;
