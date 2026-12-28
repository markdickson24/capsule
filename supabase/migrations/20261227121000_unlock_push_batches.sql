-- Unlock, reminder and "open for photos" pushes in small batches. A run used to
-- stamp every due capsule first and send at the end, so a run killed in between
-- lost them all. Additive: the deployed functions keep working until redeployed.

-- Forget dead push tokens, only where the user still has that token.
create or replace function public.clear_push_tokens(p_user_ids uuid[], p_tokens text[])
returns void
language sql security definer set search_path = ''
as $$
  update public.users u set push_token = null
    from unnest(p_user_ids, p_tokens) as d(id, token)
   where u.id = d.id and u.push_token = d.token;
$$;

-- An unlock push being sent. A table of its own, so capsules (read by clients
-- and in the realtime publication) gains no column.
create table if not exists public.unlock_push_leases (
  capsule_id uuid primary key references public.capsules on delete cascade,
  claimed_at timestamptz not null,
  attempts int not null default 1
);
alter table public.unlock_push_leases enable row level security;
revoke all on public.unlock_push_leases from anon, authenticated;

create or replace function public.open_due_capsules(p_limit int default 1000)
returns int
language sql security definer set search_path = ''
as $$
  with due as (
    select id from public.capsules
     where status = 'active' and unlock_mode = 'time' and unlock_at <= now()
     order by unlock_at
     limit p_limit
     for no key update skip locked
  ), opened as (
    update public.capsules c set status = 'unlocked' from due where c.id = due.id returning 1
  )
  select count(*)::int from opened;
$$;

-- One jsonb value, because PostgREST cuts set results at 1,000 rows.
create or replace function public._capsule_push_payload(p_capsule_ids uuid[])
returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'title', c.title, 'unlock_at', c.unlock_at, 'from_schedule', c.from_schedule,
      'group_name', g.name,
      'members', (
        select coalesce(jsonb_agg(jsonb_build_object('user_id', m.user_id, 'token', u.push_token)), '[]')
          from public.capsule_members m
          join public.users u on u.id = m.user_id
         where m.capsule_id = c.id and m.joined_at is not null
      )) order by c.unlock_at, c.id), '[]')
    from public.capsules c
    left join public.groups g on g.id = c.group_id
   where c.id = any(p_capsule_ids);
$$;

create or replace function public.claim_unlock_pushes(p_max_capsules int default 200, p_max_recipients int default 500)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_ids uuid[];
  v_first uuid[];
begin
  -- Three tries are enough: stop owing the push.
  with gone as (
    delete from public.unlock_push_leases
     where attempts >= 3 and claimed_at < now() - interval '5 minutes'
    returning capsule_id
  )
  update public.capsules c set unlock_notified_at = now()
    from gone where c.id = gone.capsule_id and c.unlock_notified_at is null;

  with locked as materialized (
    select c.id, c.unlock_at from public.capsules c
     where c.status = 'unlocked' and c.unlock_mode = 'time' and c.unlock_notified_at is null
       and not exists (select 1 from public.unlock_push_leases l
                        where l.capsule_id = c.id and l.claimed_at >= now() - interval '5 minutes')
     order by c.unlock_at, c.id
     limit p_max_capsules
     for no key update of c skip locked
  ), sized as (
    select l.id, l.unlock_at, coalesce(sum(n.members) over (
             order by l.unlock_at, l.id rows between unbounded preceding and 1 preceding), 0) as before
      from locked l
     cross join lateral (select count(*) as members from public.capsule_members m
                          where m.capsule_id = l.id and m.joined_at is not null) n
  ), claimed as (
    -- Only the rows returned here are ours. The row lock is not enough: a run
    -- that looked before another one committed can still lock the same capsule
    -- afterwards, and only the lease shows it is taken.
    insert into public.unlock_push_leases as lease (capsule_id, claimed_at)
    select id, now() from sized where before < p_max_recipients
    on conflict (capsule_id) do update set claimed_at = now(), attempts = lease.attempts + 1
      where lease.claimed_at < now() - interval '5 minutes'
    returning lease.capsule_id, lease.attempts
  )
  select array_agg(capsule_id), array_agg(capsule_id) filter (where attempts = 1)
    into v_ids, v_first from claimed;

  -- The Alerts rows, once, whatever happens to the push.
  insert into public.notifications (user_id, capsule_id, type, pushed_at)
  select m.user_id, m.capsule_id, 'unlock', now()
    from public.capsule_members m
   where m.capsule_id = any(v_first) and m.joined_at is not null;

  return public._capsule_push_payload(v_ids);
end $$;

create or replace function public.finish_unlock_pushes(p_capsule_ids uuid[])
returns void
language sql security definer set search_path = ''
as $$
  update public.capsules set unlock_notified_at = now()
   where id = any(p_capsule_ids) and unlock_notified_at is null;
  delete from public.unlock_push_leases where capsule_id = any(p_capsule_ids);
$$;

-- Every due tier is stamped at once, so a capsule gets one reminder a run.
create or replace function public.claim_unlock_reminders(p_max_capsules int default 200, p_max_recipients int default 500)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  with locked as materialized (
    select c.id, c.unlock_at from public.capsules c
     where c.status = 'active' and c.unlock_mode = 'time' and c.unlock_at > now()
       and c.unlock_at <= now() + interval '24 hours'
       and ((c.unlock_reminder_1d_sent_at is null)
         or (c.unlock_reminder_1h_sent_at is null and c.unlock_at <= now() + interval '1 hour')
         or (c.unlock_reminder_10m_sent_at is null and c.unlock_at <= now() + interval '10 minutes'))
     order by c.unlock_at, c.id
     limit p_max_capsules
     for no key update of c skip locked
  ), sized as (
    select l.id, coalesce(sum(n.members) over (
             order by l.unlock_at, l.id rows between unbounded preceding and 1 preceding), 0) as before
      from locked l
     cross join lateral (select count(*) as members from public.capsule_members m
                          where m.capsule_id = l.id and m.joined_at is not null) n
  ), stamped as (
    update public.capsules c set
      unlock_reminder_1d_sent_at = coalesce(c.unlock_reminder_1d_sent_at, now()),
      unlock_reminder_1h_sent_at = coalesce(c.unlock_reminder_1h_sent_at,
        case when c.unlock_at <= now() + interval '1 hour' then now() end),
      unlock_reminder_10m_sent_at = coalesce(c.unlock_reminder_10m_sent_at,
        case when c.unlock_at <= now() + interval '10 minutes' then now() end)
      from sized s
     where c.id = s.id and s.before < p_max_recipients
    returning c.id
  )
  select array_agg(id) into v_ids from stamped;

  insert into public.notifications (user_id, capsule_id, type, pushed_at)
  select m.user_id, m.capsule_id, 'unlock_reminder', now()
    from public.capsule_members m
   where m.capsule_id = any(v_ids) and m.joined_at is not null;

  return public._capsule_push_payload(v_ids);
end $$;

create or replace function public.claim_capsule_starts(p_max_capsules int default 200, p_max_recipients int default 500)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  with locked as materialized (
    select c.id, c.contribution_start_at from public.capsules c
     where c.contribution_start_at is not null and c.contribution_start_at <= now()
       and c.contribution_start_notified_at is null and c.status = 'active'
     order by c.contribution_start_at, c.id
     limit p_max_capsules
     for no key update of c skip locked
  ), sized as (
    select l.id, coalesce(sum(n.members) over (
             order by l.contribution_start_at, l.id rows between unbounded preceding and 1 preceding), 0) as before
      from locked l
     cross join lateral (select count(*) as members from public.capsule_members m
                          where m.capsule_id = l.id and m.joined_at is not null) n
  ), stamped as (
    update public.capsules c set contribution_start_notified_at = now()
      from sized s
     where c.id = s.id and s.before < p_max_recipients
    returning c.id
  )
  select array_agg(id) into v_ids from stamped;

  insert into public.notifications (user_id, capsule_id, type, pushed_at)
  select m.user_id, m.capsule_id, 'capsule_started', now()
    from public.capsule_members m
   where m.capsule_id = any(v_ids) and m.joined_at is not null;

  return public._capsule_push_payload(v_ids);
end $$;

revoke all on function public.clear_push_tokens(uuid[], text[]) from public, anon, authenticated;
revoke all on function public.open_due_capsules(int) from public, anon, authenticated;
revoke all on function public._capsule_push_payload(uuid[]) from public, anon, authenticated, service_role;
revoke all on function public.claim_unlock_pushes(int, int) from public, anon, authenticated;
revoke all on function public.finish_unlock_pushes(uuid[]) from public, anon, authenticated;
revoke all on function public.claim_unlock_reminders(int, int) from public, anon, authenticated;
revoke all on function public.claim_capsule_starts(int, int) from public, anon, authenticated;
grant execute on function public.clear_push_tokens(uuid[], text[]) to service_role;
grant execute on function public.open_due_capsules(int) to service_role;
grant execute on function public.claim_unlock_pushes(int, int) to service_role;
grant execute on function public.finish_unlock_pushes(uuid[]) to service_role;
grant execute on function public.claim_unlock_reminders(int, int) to service_role;
grant execute on function public.claim_capsule_starts(int, int) to service_role;
