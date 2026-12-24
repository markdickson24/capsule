-- Groups rework: invite codes and joining, a schedule that runs in the database,
-- dorm-sized limits, early look and removal. Installed apps keep working: every
-- column is additive and the old create_group_with_creator call still resolves.
--
-- Group rows are locked FOR NO KEY UPDATE, not FOR UPDATE: inserting a member
-- already holds a key-share lock on the group (the FK check), so two inserts
-- upgrading to FOR UPDATE would deadlock.

-- ── Columns and tables ──────────────────────────────────────────────────────

alter table public.groups
  add column time_zone text,
  add column invite_code text not null default substr(replace(gen_random_uuid()::text, '-', ''), 1, 12),
  add column member_limit int,
  add column photo_limit int,
  add column owner_early_look boolean not null default false,
  add constraint groups_invite_code_key unique (invite_code),
  add constraint groups_invite_code_format check (invite_code ~ '^[a-z0-9-]{3,32}$'),
  -- timezone() raises on an unknown zone, which would otherwise fail every cron tick.
  add constraint groups_time_zone_check check (
    time_zone is null or timezone(time_zone, timestamptz '2000-01-01 00:00+00') is not null
  );

alter table public.capsules add column from_schedule boolean not null default false;
grant select (from_schedule) on public.capsules to authenticated;

create table public.group_removed_members (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  -- set null, not cascade: the ban outlives the account of whoever removed them
  removed_by uuid references public.users(id) on delete set null,
  removed_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
alter table public.group_removed_members enable row level security;
revoke all on public.group_removed_members from anon, authenticated;

-- The columns installed apps write, plus time_zone.
revoke update on public.groups from anon, authenticated;
grant update (
  name, recurrence_interval, unlock_duration_hours, next_capsule_at, next_reminder_sent_at,
  reminder_lead_hours, recurrence_paused_at, anchor_weekday, anchor_day_of_month,
  anchor_month, anchor_day, anchor_hour, anchor_minute, time_zone
) on public.groups to authenticated;

-- ── Internal helpers ────────────────────────────────────────────────────────

create function public.group_next_occurrence(p_group_id uuid, p_from timestamptz)
returns timestamptz
language plpgsql stable security definer set search_path = ''
as $$
declare
  g public.groups%rowtype;
  v_zone text;
  v_after timestamptz := p_from + interval '1 hour';
  v_local date;
  v_time time;
  v_month date;
  v_date date;
  v_at timestamptz;
begin
  select * into g from public.groups where id = p_group_id;
  if not found or g.recurrence_interval = 'manual'
     or (g.recurrence_interval = 'weekly' and g.anchor_weekday is null)
     or (g.recurrence_interval = 'monthly' and g.anchor_day_of_month is null)
     or (g.recurrence_interval = 'yearly' and (g.anchor_month is null or g.anchor_day is null)) then
    return null;
  end if;

  v_zone := coalesce(g.time_zone, 'UTC');
  v_local := (v_after at time zone v_zone)::date;
  v_time := make_time(coalesce(g.anchor_hour, 9), coalesce(g.anchor_minute, 0), 0);

  for i in 0..2 loop
    if g.recurrence_interval = 'weekly' then
      v_date := v_local + ((g.anchor_weekday - extract(dow from v_local)::int + 7) % 7) + 7 * i;
    else
      v_month := case g.recurrence_interval
        when 'monthly' then (date_trunc('month', v_local::timestamp) + make_interval(months => i))::date
        else make_date(extract(year from v_local)::int + i, g.anchor_month, 1)
      end;
      -- a day past the month's end is its last day
      v_date := v_month + least(
        case g.recurrence_interval when 'monthly' then g.anchor_day_of_month else g.anchor_day end,
        extract(day from v_month + interval '1 month - 1 day')::int
      ) - 1;
    end if;
    v_at := (v_date + v_time) at time zone v_zone;
    if v_at > v_after then
      return v_at;
    end if;
  end loop;
  return null;
end $$;

create function public.group_is_large(p_group_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select member_limit > 50 from public.groups where id = p_group_id), false)
      or (select count(*) from public.group_members where group_id = p_group_id) > 50
$$;

create function public._group_capsule_title(
  p_name text, p_interval text, p_time_zone text, p_start timestamptz, p_opens timestamptz
)
returns text
language plpgsql stable set search_path = ''
as $$
declare
  v_open date := (p_opens at time zone coalesce(p_time_zone, 'UTC'))::date;
  v_from date := greatest((p_start at time zone coalesce(p_time_zone, 'UTC'))::date, v_open - 6);
begin
  return p_name || ' — ' || case p_interval
    when 'monthly' then to_char(v_open - 15, 'FMMonth')
    when 'yearly' then to_char(v_open - 182, 'YYYY')
    else to_char(v_from, 'Mon FMDD') || case
      when v_from = v_open then ''
      when to_char(v_from, 'YYYYMM') = to_char(v_open, 'YYYYMM') then ' – ' || to_char(v_open, 'FMDD')
      else ' – ' || to_char(v_open, 'Mon FMDD')
    end
  end;
end $$;

create function public._group_collecting_capsule(p_group_id uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select id from public.capsules
   where group_id = p_group_id and from_schedule and status = 'active' and unlock_at > now()
     -- proximity and both keep a placeholder unlock_at that would stall the schedule
     and unlock_mode = 'time'
   order by unlock_at
   limit 1
$$;

create function public._capsule_member_cap(p_capsule_id uuid)
returns int
language sql stable security definer set search_path = ''
as $$
  -- 10 / 50: keep in sync with src/lib/tierLimits.ts
  select coalesce(g.member_limit, case when u.subscription_tier = 'free' then 10 else 50 end)
    from public.capsules c
    left join public.groups g on g.id = c.group_id
    left join public.users u on u.id = c.owner_id
   where c.id = p_capsule_id
$$;

create function public._capsule_has_room(p_capsule_id uuid, p_user_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.capsules where id = p_capsule_id and owner_id = p_user_id)
      or exists (select 1 from public.capsule_members where capsule_id = p_capsule_id and user_id = p_user_id)
      or (select count(*) from public.capsule_members where capsule_id = p_capsule_id)
         < public._capsule_member_cap(p_capsule_id)
$$;

-- The one way the cycle, the group_members trigger and join_group put a person
-- in a group capsule. p_capped skips a full capsule instead of raising.
create function public._group_add_to_capsule(p_capsule_id uuid, p_user_id uuid, p_capped boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  c public.capsules%rowtype;
  v_large boolean;
  v_weekly boolean;
begin
  select * into c from public.capsules where id = p_capsule_id;
  if not found then
    return;
  end if;

  if (select auth.uid()) = p_user_id then
    if exists (select 1 from public.capsule_member_revocations
                where capsule_id = p_capsule_id and user_id = p_user_id) then
      return;
    end if;
  else
    delete from public.capsule_member_revocations where capsule_id = p_capsule_id and user_id = p_user_id;
  end if;

  -- Update first: the member-limit trigger fires even for an insert that conflicts.
  update public.capsule_members set joined_at = coalesce(joined_at, now())
   where capsule_id = p_capsule_id and user_id = p_user_id;
  if not found then
    if p_capped then
      -- same key as enforce_member_limit, so a direct invite cannot slip in between
      perform pg_advisory_xact_lock(hashtextextended('enforce_member_limit:' || p_capsule_id::text, 0));
      if not public._capsule_has_room(p_capsule_id, p_user_id) then
        return;
      end if;
    end if;
    insert into public.capsule_members (capsule_id, user_id, role, joined_at)
    values (p_capsule_id, p_user_id, case when p_user_id = c.owner_id then 'owner' else 'contributor' end, now())
    on conflict (capsule_id, user_id) do update set joined_at = coalesce(capsule_members.joined_at, now());
  end if;

  v_large := public.group_is_large(c.group_id);
  v_weekly := c.from_schedule
    and exists (select 1 from public.groups where id = c.group_id and recurrence_interval = 'weekly');

  -- A stamp that is already set counts as sent, so the nudge never goes out.
  if v_large or v_weekly then
    update public.capsule_members
       set contribution_nudge_7d_sent_at = coalesce(contribution_nudge_7d_sent_at, now()),
           contribution_nudge_3d_sent_at = case when v_large then coalesce(contribution_nudge_3d_sent_at, now())
                                                else contribution_nudge_3d_sent_at end
     where capsule_id = p_capsule_id and user_id = p_user_id;
  end if;
  if v_large then
    update public.capsules
       set unlock_reminder_1d_sent_at = coalesce(unlock_reminder_1d_sent_at, now()),
           unlock_reminder_10m_sent_at = coalesce(unlock_reminder_10m_sent_at, now())
     where id = p_capsule_id
       and (unlock_reminder_1d_sent_at is null or unlock_reminder_10m_sent_at is null);
  end if;
end $$;

-- Shared by join_group and its preview, for someone not yet in the group.
create function public._group_is_full(p_group_id uuid, p_user_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select (select count(*) from public.group_members where group_id = g.id)
         >= coalesce(g.member_limit, case when u.subscription_tier = 'free' then 10 else 50 end)
      or coalesce(not public._capsule_has_room(public._group_collecting_capsule(g.id), p_user_id)
                  and public._group_collecting_capsule(g.id) is not null, false)
    from public.groups g join public.users u on u.id = g.created_by
   where g.id = p_group_id
$$;

revoke all on function public.group_next_occurrence(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.group_next_occurrence(uuid, timestamptz) to service_role;
revoke all on function public.group_is_large(uuid) from public, anon, authenticated;
grant execute on function public.group_is_large(uuid) to service_role;
revoke all on function public._group_capsule_title(text, text, text, timestamptz, timestamptz)
  from public, anon, authenticated, service_role;
revoke all on function public._group_collecting_capsule(uuid) from public, anon, authenticated, service_role;
revoke all on function public._capsule_member_cap(uuid) from public, anon, authenticated, service_role;
revoke all on function public._capsule_has_room(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public._group_add_to_capsule(uuid, uuid, boolean) from public, anon, authenticated, service_role;
revoke all on function public._group_is_full(uuid, uuid) from public, anon, authenticated, service_role;

-- ── The cycle ───────────────────────────────────────────────────────────────

create function public.run_group_cycle(p_group_id uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  g public.groups%rowtype;
  v_next timestamptz;
  v_capsule uuid := gen_random_uuid();
  v_user uuid;
begin
  select * into g from public.groups where id = p_group_id for no key update;
  if not found or g.recurrence_interval = 'manual' or g.recurrence_paused_at is not null
     or g.next_capsule_at is null or g.next_capsule_at > now() then
    return null;
  end if;

  select unlock_at into v_next from public.capsules where id = public._group_collecting_capsule(g.id);
  if v_next is not null then
    update public.groups set next_capsule_at = v_next, next_reminder_sent_at = null where id = g.id;
    return null;
  end if;

  -- null when the anchor is missing: the group is then never due
  v_next := public.group_next_occurrence(g.id, now());
  if v_next is null
     or (select subscription_tier from public.users where id = g.created_by) is distinct from 'pro' then
    update public.groups set next_capsule_at = v_next, next_reminder_sent_at = null where id = g.id;
    return null;
  end if;

  insert into public.capsules
    (id, owner_id, title, status, visibility, unlock_at, unlock_mode, group_id, owner_preview_locked, from_schedule)
  values
    (v_capsule, g.created_by,
     public._group_capsule_title(g.name, g.recurrence_interval, g.time_zone, now(), v_next),
     'active', 'invite', v_next, 'time', g.id, true, true);

  update public.groups
     set next_capsule_at = v_next, last_capsule_at = now(), next_reminder_sent_at = null
   where id = g.id;

  for v_user in
    select g.created_by
    union
    select user_id from public.group_members where group_id = g.id
  loop
    perform public._group_add_to_capsule(v_capsule, v_user, false);
  end loop;

  -- Mirrors the `general` pool in src/lib/awardPool.ts.
  insert into public.superlative_categories
    (capsule_id, suggested_by, label, target_type, status, is_default, promoted_at)
  select v_capsule, g.created_by, pool.label, pool.target_type, 'live', true, now()
    from (values
      ('Best photo', 'media'), ('Funniest moment', 'media'), ('Life of the group', 'person'),
      ('Best candid', 'media'), ('Most likely to be late', 'person'), ('Biggest jokester', 'person'),
      ('Best group shot', 'media'), ('Most photogenic', 'person'), ('Most memorable moment', 'media'),
      ('Best vibe', 'person')
    ) as pool(label, target_type)
   order by random()
   limit 4;

  return v_capsule;
end $$;

revoke all on function public.run_group_cycle(uuid) from public, anon, authenticated;
grant execute on function public.run_group_cycle(uuid) to service_role;

-- ── Creating a group ────────────────────────────────────────────────────────

drop function public.create_group_with_creator(
  text, text, int, timestamptz, int, int, int, int, int, int, int
);

-- p_next_capsule_at stays for installed apps and is ignored.
create function public.create_group_with_creator(
  p_name text,
  p_recurrence_interval text,
  p_unlock_duration_hours integer,
  p_next_capsule_at timestamp with time zone default null::timestamp with time zone,
  p_anchor_weekday integer default null::integer,
  p_anchor_day_of_month integer default null::integer,
  p_anchor_month integer default null::integer,
  p_anchor_day integer default null::integer,
  p_anchor_hour integer default null::integer,
  p_anchor_minute integer default null::integer,
  p_reminder_lead_hours integer default null::integer,
  p_time_zone text default null::text
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_group_id uuid := gen_random_uuid();
begin
  if v_uid is null then
    raise exception 'Not signed in';
  end if;

  -- Recurring groups (auto-creating capsules on a schedule) are a Capsule Pro
  -- feature; 'manual' groups stay free. Keep in sync with the client gate in
  -- CreateGroupScreen and src/lib/tierLimits.ts.
  if p_recurrence_interval <> 'manual'
     and (select subscription_tier from public.users where id = v_uid) = 'free' then
    raise exception 'GROUP_RECURRENCE_PRO';
  end if;

  insert into public.groups (
    id, name, created_by, recurrence_interval, unlock_duration_hours,
    next_capsule_at, anchor_weekday, anchor_day_of_month, anchor_month,
    anchor_day, anchor_hour, anchor_minute, reminder_lead_hours, time_zone
  ) values (
    v_group_id, p_name, v_uid, p_recurrence_interval, p_unlock_duration_hours,
    case when p_recurrence_interval <> 'manual' then now() end,
    p_anchor_weekday, p_anchor_day_of_month, p_anchor_month,
    p_anchor_day, p_anchor_hour, p_anchor_minute, p_reminder_lead_hours, p_time_zone
  );

  insert into public.group_members (group_id, user_id)
  values (v_group_id, v_uid);

  perform public.run_group_cycle(v_group_id);

  return v_group_id;
end;
$function$;

revoke all on function public.create_group_with_creator(
  text, text, int, timestamptz, int, int, int, int, int, int, int, text
) from public, anon, authenticated;
grant execute on function public.create_group_with_creator(
  text, text, int, timestamptz, int, int, int, int, int, int, int, text
) to authenticated;

-- ── Triggers on groups and group_members ────────────────────────────────────

-- A signed-in client never sets next_capsule_at; it follows the schedule.
create function public._group_schedule_edited()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_changed boolean;
begin
  -- Only the anchors the interval uses: installed apps fill the others in on every save.
  v_changed :=
    new.recurrence_interval is distinct from old.recurrence_interval
    or new.time_zone is distinct from old.time_zone
    or new.recurrence_paused_at is distinct from old.recurrence_paused_at
    or (new.recurrence_interval <> 'manual'
        and (new.anchor_hour, new.anchor_minute) is distinct from (old.anchor_hour, old.anchor_minute))
    or (new.recurrence_interval = 'weekly' and new.anchor_weekday is distinct from old.anchor_weekday)
    or (new.recurrence_interval = 'monthly' and new.anchor_day_of_month is distinct from old.anchor_day_of_month)
    or (new.recurrence_interval = 'yearly'
        and (new.anchor_month, new.anchor_day) is distinct from (old.anchor_month, old.anchor_day));

  if not v_changed then
    new.next_capsule_at := old.next_capsule_at;
  elsif new.recurrence_interval = 'manual' then
    new.next_capsule_at := null;
  else
    new.next_capsule_at := coalesce(
      (select unlock_at from public.capsules where id = public._group_collecting_capsule(new.id)),
      now()
    );
  end if;

  if new.next_capsule_at is distinct from old.next_capsule_at then
    new.next_reminder_sent_at := null;
  elsif new.reminder_lead_hours is not distinct from old.reminder_lead_hours then
    new.next_reminder_sent_at := old.next_reminder_sent_at;
  end if;
  return new;
end $$;

-- current_user is the function owner inside our definer functions, so their writes pass untouched.
create trigger sync_group_schedule
  before update on public.groups
  for each row when (current_user in ('authenticated', 'anon'))
  execute function public._group_schedule_edited();

-- delete_my_account hands the group on; early look does not go with it.
create function public._group_owner_changed()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if (select auth.role()) = 'authenticated' then
    new.owner_early_look := false;
  end if;
  return new;
end $$;

create trigger reset_group_early_look
  before update of created_by on public.groups
  for each row when (old.created_by is distinct from new.created_by)
  execute function public._group_owner_changed();

create function public._group_member_added()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_capsule uuid;
begin
  perform 1 from public.groups where id = new.group_id for no key update;
  delete from public.group_removed_members where group_id = new.group_id and user_id = new.user_id;
  v_capsule := public._group_collecting_capsule(new.group_id);
  if v_capsule is not null then
    perform public._group_add_to_capsule(v_capsule, new.user_id, true);
  end if;
  return new;
end $$;

create trigger on_group_member_added
  after insert on public.group_members
  for each row execute function public._group_member_added();

create function public._group_member_removed()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- Leaving is not a ban. A cascade from a deleted group or account has nothing to record.
  if (select auth.uid()) is distinct from old.user_id
     and exists (select 1 from public.groups where id = old.group_id)
     and exists (select 1 from public.users where id = old.user_id) then
    insert into public.group_removed_members (group_id, user_id, removed_by)
    values (old.group_id, old.user_id, (select auth.uid()))
    on conflict (group_id, user_id) do update set removed_by = excluded.removed_by, removed_at = now();
  end if;
  return old;
end $$;

create trigger on_group_member_removed
  after delete on public.group_members
  for each row execute function public._group_member_removed();

revoke all on function public._group_schedule_edited() from public, anon, authenticated, service_role;
revoke all on function public._group_owner_changed() from public, anon, authenticated, service_role;
revoke all on function public._group_member_added() from public, anon, authenticated, service_role;
revoke all on function public._group_member_removed() from public, anon, authenticated, service_role;

-- ── Joining by code ─────────────────────────────────────────────────────────

create function public.group_join_preview(p_code text)
returns table (
  group_id uuid, name text, owner_name text, member_count int, is_full boolean, opens_at timestamptz,
  recurrence_interval text, early_look boolean, already_member boolean, has_last boolean, current_capsule_id uuid
)
language sql stable security definer set search_path = ''
as $$
  select g.id, g.name, u.display_name,
    (select count(*)::int from public.group_members m where m.group_id = g.id),
    not me.is_member and public._group_is_full(g.id, (select auth.uid())),
    coalesce(
      c.unlock_at,
      case when g.recurrence_interval <> 'manual' and g.recurrence_paused_at is null then g.next_capsule_at end
    ),
    g.recurrence_interval,
    g.owner_early_look,
    me.is_member,
    exists (select 1 from public.capsules o where o.group_id = g.id and o.status = 'unlocked'),
    c.id
  from public.groups g
  join public.users u on u.id = g.created_by
  left join public.capsules c on c.id = public._group_collecting_capsule(g.id)
  cross join lateral (
    select exists (
      select 1 from public.group_members m where m.group_id = g.id and m.user_id = (select auth.uid())
    ) as is_member
  ) me
  where g.invite_code = lower(p_code)
$$;

create function public.join_group(p_code text)
returns table (status text, group_id uuid, capsule_id uuid)
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_group uuid;
  v_capsule uuid;
begin
  if v_uid is null then
    raise exception 'Not signed in';
  end if;

  select g.id into v_group from public.groups g where g.invite_code = lower(p_code) for no key update;
  if v_group is null then
    return query select 'not_found'::text, null::uuid, null::uuid;
    return;
  end if;

  if exists (select 1 from public.group_members m where m.group_id = v_group and m.user_id = v_uid) then
    return query select 'already'::text, v_group, public._group_collecting_capsule(v_group);
    return;
  end if;
  if exists (select 1 from public.group_removed_members r where r.group_id = v_group and r.user_id = v_uid) then
    return query select 'removed'::text, v_group, null::uuid;
    return;
  end if;
  if public._group_is_full(v_group, v_uid) then
    return query select 'full'::text, v_group, null::uuid;
    return;
  end if;

  insert into public.group_members (group_id, user_id) values (v_group, v_uid);

  -- Everything not opened yet, and the one opened most recently.
  for v_capsule in
    select c.id from public.capsules c where c.group_id = v_group and c.status = 'active'
    union all
    (select c.id from public.capsules c
      where c.group_id = v_group and c.status = 'unlocked'
      order by c.unlocked_at desc nulls last
      limit 1)
  loop
    perform public._group_add_to_capsule(v_capsule, v_uid, true);
  end loop;

  return query select 'joined'::text, v_group, public._group_collecting_capsule(v_group);
end $$;

-- ── Owner actions ───────────────────────────────────────────────────────────

create function public.reset_group_invite_code(p_group_id uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_code text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
begin
  update public.groups set invite_code = v_code
   where id = p_group_id and created_by = (select auth.uid());
  if not found then
    raise exception 'NOT_ALLOWED';
  end if;
  return v_code;
end $$;

create function public.remove_group_photo(p_media_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.media m
   using public.capsules c, public.groups g
   where m.id = p_media_id and c.id = m.capsule_id and g.id = c.group_id
     and g.created_by = (select auth.uid()) and g.owner_early_look;
  if not found then
    raise exception 'NOT_ALLOWED';
  end if;
end $$;

create function public.remove_group_person(p_group_id uuid, p_user_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_capsules uuid[];
begin
  perform 1 from public.groups
    where id = p_group_id and created_by = v_uid and owner_early_look
    for no key update;
  if not found or p_user_id = v_uid then
    raise exception 'NOT_ALLOWED';
  end if;

  -- Recorded here too: they may be in the capsule without being in the group.
  insert into public.group_removed_members (group_id, user_id, removed_by)
  values (p_group_id, p_user_id, v_uid)
  on conflict (group_id, user_id) do update set removed_by = excluded.removed_by, removed_at = now();
  delete from public.group_members where group_id = p_group_id and user_id = p_user_id;

  select coalesce(array_agg(id), '{}') into v_capsules
    from public.capsules
   where group_id = p_group_id and from_schedule and status = 'active' and owner_id = v_uid;
  delete from public.media where capsule_id = any(v_capsules) and uploader_id = p_user_id;
  delete from public.contribution_activity_pending where capsule_id = any(v_capsules) and uploader_id = p_user_id;
  delete from public.capsule_members where capsule_id = any(v_capsules) and user_id = p_user_id;
end $$;

-- Both halves: any member can create a capsule in a group and own it.
create function public.is_early_look_owner(p_capsule_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.capsules c
    join public.groups g on g.id = c.group_id
    where c.id = p_capsule_id
      and c.owner_id = (select auth.uid())
      and g.created_by = (select auth.uid())
      and g.owner_early_look
  )
$$;

revoke all on function public.group_join_preview(text) from public, anon, authenticated, service_role;
grant execute on function public.group_join_preview(text) to anon, authenticated;
revoke all on function public.join_group(text) from public, anon, authenticated, service_role;
grant execute on function public.join_group(text) to authenticated;
revoke all on function public.reset_group_invite_code(uuid) from public, anon, authenticated, service_role;
grant execute on function public.reset_group_invite_code(uuid) to authenticated;
revoke all on function public.remove_group_photo(uuid) from public, anon, authenticated, service_role;
grant execute on function public.remove_group_photo(uuid) to authenticated;
revoke all on function public.remove_group_person(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.remove_group_person(uuid, uuid) to authenticated;
revoke all on function public.is_early_look_owner(uuid) from public, anon, authenticated, service_role;
grant execute on function public.is_early_look_owner(uuid) to authenticated;

-- ── Early look policies ─────────────────────────────────────────────────────

-- A second permissive policy (OR'd with the existing one) rather than a new
-- clause in it: that one also applies to anon, which may not execute the function.
create policy "Group owners can view media early" on public.media
  for select to authenticated
  using (public.is_early_look_owner(capsule_id));

-- Folder names are compared as text: casting a non-uuid folder would break every read.
alter policy "Members can read their capsule media" on storage.objects
  using (
    bucket_id = 'capsule-media'
    and (
      exists (
        select 1
        from public.capsules c
        join public.capsule_members cm on cm.capsule_id = c.id
        where (c.id)::text = (storage.foldername(objects.name))[1]
          and cm.user_id = (select auth.uid())
          and cm.joined_at is not null
          and (
            c.status = 'unlocked'
            or (cm.role in ('owner', 'contributor') and not c.owner_preview_locked)
          )
      )
      or exists (
        select 1 from public.capsules c
        where (c.id)::text = (storage.foldername(objects.name))[1]
          and public.is_early_look_owner(c.id)
      )
    )
  );

-- ── Replaced functions (bodies start from the live definitions) ─────────────

-- Self-insert also refuses someone removed from the group, for scheduled
-- capsules: their ids are on the public join page.
create or replace function public.can_insert_capsule_member(p_capsule_id uuid, p_user_id uuid)
returns boolean language plpgsql security definer set search_path = 'public' as $$
begin
  if p_user_id = (select auth.uid()) then
    return not exists (
      select 1 from capsule_member_revocations
      where capsule_id = p_capsule_id and user_id = p_user_id
    ) and not exists (
      select 1 from capsules c
      join group_removed_members r on r.group_id = c.group_id
      where c.id = p_capsule_id and c.from_schedule and r.user_id = p_user_id
    );
  end if;

  if exists (
    select 1 from capsules
    where id = p_capsule_id and owner_id = (select auth.uid())
  ) then
    delete from capsule_member_revocations
      where capsule_id = p_capsule_id and user_id = p_user_id;
    return true;
  end if;

  return false;
end;
$$;

create or replace function public.notify_on_invite()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_group_id uuid;
  v_owner_id uuid;
  v_from_schedule boolean;
begin
  if new.role != 'owner' and new.joined_at is null then
    insert into public.notifications (user_id, capsule_id, type, sent_at)
    values (new.user_id, new.capsule_id, 'invite', now());
  elsif new.role != 'owner' and new.joined_at is not null then
    select group_id, owner_id, from_schedule into v_group_id, v_owner_id, v_from_schedule
      from public.capsules where id = new.capsule_id;

    -- Nobody is told about a scheduled capsule, or about joining one themselves.
    if v_group_id is not null and not v_from_schedule
       and new.user_id is distinct from (select auth.uid()) then
      -- pushed_at stamped here: the caller sends the Expo push in the same request.
      insert into public.notifications (user_id, capsule_id, actor_id, type, sent_at, pushed_at)
      values (new.user_id, new.capsule_id, v_owner_id, 'group_capsule', now(), now());
    end if;
  end if;
  return new;
end;
$function$;

create or replace function public.notify_contribution_activity()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_is_video int := case when new.media_type = 'video' then 1 else 0 end;
begin
  if public.group_is_large((select group_id from public.capsules where id = new.capsule_id)) then
    return new;
  end if;
  insert into public.contribution_activity_pending as cap
    (capsule_id, uploader_id, photo_count, video_count, last_upload_at)
  values (new.capsule_id, new.uploader_id, 1, v_is_video, now())
  on conflict (capsule_id, uploader_id) do update
    set photo_count = cap.photo_count + 1,
        video_count = cap.video_count + v_is_video,
        last_upload_at = now();
  return new;
end;
$$;

create or replace function public.enforce_member_limit()
returns trigger language plpgsql security definer set search_path to '' as $$
declare
  v_owner uuid;
  v_cap int;
  v_count int;
begin
  if coalesce((select auth.role()), '') not in ('authenticated', 'anon') then
    return new;
  end if;
  select owner_id into v_owner from public.capsules where id = new.capsule_id;
  if new.user_id = v_owner then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('enforce_member_limit:' || new.capsule_id::text, 0));
  v_cap := public._capsule_member_cap(new.capsule_id);
  select count(*) into v_count from public.capsule_members where capsule_id = new.capsule_id;
  if v_count >= v_cap then
    raise exception 'MEMBER_LIMIT_REACHED';
  end if;
  return new;
end $$;

create or replace function public.enforce_photo_limit()
returns trigger language plpgsql security definer set search_path to '' as $$
declare
  v_tier text;
  v_limit int;
  v_cap int;
  v_count int;
begin
  if coalesce((select auth.role()), '') not in ('authenticated', 'anon') then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('enforce_photo_limit:' || new.capsule_id::text, 0));
  select u.subscription_tier, g.photo_limit into v_tier, v_limit
    from public.capsules c
    join public.users u on u.id = c.owner_id
    left join public.groups g on g.id = c.group_id
    where c.id = new.capsule_id;
  v_cap := coalesce(v_limit, case when v_tier = 'free' then 20 else 1000 end);  -- keep in sync with src/lib/tierLimits.ts
  select count(*) into v_count from public.media where capsule_id = new.capsule_id;
  if v_count >= v_cap then
    raise exception 'PHOTO_LIMIT_REACHED';
  end if;
  return new;
end $$;

-- At most 500 rows a call; the caller loops until none come back.
create or replace function public.claim_contribution_nudge_tier(p_tier text)
returns table (user_id uuid, capsule_id uuid, capsule_title text, effective_deadline timestamptz)
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_window interval := case p_tier when '7d' then interval '7 days' when '3d' then interval '3 days'
                                   when '1d' then interval '1 day' end;
begin
  if v_window is null then
    raise exception 'claim_contribution_nudge_tier: invalid tier %', p_tier;
  end if;

  return query
    with due as (
      select cm.id,
             c.title,
             coalesce(c.contribution_lock_at, case when c.unlock_mode in ('time', 'both') then c.unlock_at end) as deadline
      from public.capsule_members cm
      join public.capsules c on c.id = cm.capsule_id
      where cm.joined_at is not null
        and cm.role in ('owner', 'contributor')
        and case p_tier when '7d' then cm.contribution_nudge_7d_sent_at
                        when '3d' then cm.contribution_nudge_3d_sent_at
                        else cm.contribution_nudge_1d_sent_at end is null
        and c.status = 'active'
        -- a null deadline fails both comparisons
        and now() < coalesce(c.contribution_lock_at, case when c.unlock_mode in ('time', 'both') then c.unlock_at end)
        and coalesce(c.contribution_lock_at, case when c.unlock_mode in ('time', 'both') then c.unlock_at end) <= now() + v_window
        and not exists (select 1 from public.media m where m.capsule_id = c.id and m.uploader_id = cm.user_id)
      limit 500
      for update of cm skip locked
    )
    update public.capsule_members cm
    set contribution_nudge_7d_sent_at = case when p_tier = '7d' then now() else cm.contribution_nudge_7d_sent_at end,
        contribution_nudge_3d_sent_at = case when p_tier = '3d' then now() else cm.contribution_nudge_3d_sent_at end,
        contribution_nudge_1d_sent_at = case when p_tier = '1d' then now() else cm.contribution_nudge_1d_sent_at end
    from due
    where cm.id = due.id
    returning cm.user_id, cm.capsule_id, due.title, due.deadline;
end;
$$;
