-- check_in stored and unlocked on null or impossible coordinates, one member
-- alone could open a "together" capsule, and two last check-ins at the same
-- moment could miss each other. Same signature and result shape.

create or replace function public.check_in(
  p_capsule_id uuid,
  p_lat double precision,
  p_lng double precision
) returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid          uuid := (select auth.uid());
  v_capsule      public.capsules%rowtype;
  v_total        integer;
  v_fresh        integer;
  v_max_dist     double precision;
  v_in_range     boolean;
  v_unlocked     boolean := false;
  v_fresh_cutoff timestamptz := now() - interval '10 minutes';
begin
  if not exists (
    select 1 from public.capsule_members
    where capsule_id = p_capsule_id and user_id = v_uid and joined_at is not null
  ) then
    raise exception 'Not a member of this capsule';
  end if;

  -- "is true" also rejects null and NaN
  if (p_lat between -90 and 90 and p_lng between -180 and 180) is not true then
    raise exception 'Invalid location';
  end if;

  -- Lock before writing, so two last check-ins see each other. Not FOR UPDATE:
  -- member inserts hold a key-share lock on the capsule.
  select * into v_capsule from public.capsules where id = p_capsule_id for no key update;

  update public.capsule_members
    set checkin_lat = p_lat, checkin_lng = p_lng, checkin_at = now()
    where capsule_id = p_capsule_id and user_id = v_uid;

  select count(*) into v_total
    from public.capsule_members
    where capsule_id = p_capsule_id and joined_at is not null;

  select count(*) into v_fresh
    from public.capsule_members
    where capsule_id = p_capsule_id and joined_at is not null
      and checkin_at is not null and checkin_at >= v_fresh_cutoff;

  -- largest distance between any two fresh check-ins
  select coalesce(max(public._haversine_m(
           a.checkin_lat, a.checkin_lng, b.checkin_lat, b.checkin_lng)), 0)
    into v_max_dist
    from public.capsule_members a
    join public.capsule_members b on a.capsule_id = b.capsule_id
    where a.capsule_id = p_capsule_id
      and a.joined_at is not null and b.joined_at is not null
      and a.checkin_at >= v_fresh_cutoff and b.checkin_at >= v_fresh_cutoff;

  v_in_range := v_total > 0 and v_fresh = v_total
                and v_max_dist <= v_capsule.proximity_radius_m;

  if v_capsule.status = 'active'
     and v_capsule.unlock_mode in ('proximity', 'both')
     and v_in_range
     and v_total >= 2
     and (v_capsule.unlock_mode <> 'both' or now() >= v_capsule.unlock_at)
  then
    update public.capsules set status = 'unlocked'
      where id = p_capsule_id and status = 'active';
    v_unlocked := true;
  end if;

  return json_build_object(
    'unlocked',     v_unlocked,
    'checked_in',   v_fresh,
    'total',        v_total,
    'within_range', v_in_range
  );
end;
$$;

-- Rollback:
-- create or replace function public.check_in(
--   p_capsule_id uuid,
--   p_lat double precision,
--   p_lng double precision
-- ) returns json
-- language plpgsql
-- security definer
-- set search_path = ''
-- as $$
-- declare
--   v_uid          uuid := (select auth.uid());
--   v_capsule      public.capsules%rowtype;
--   v_total        integer;
--   v_fresh        integer;
--   v_max_dist     double precision;
--   v_in_range     boolean;
--   v_unlocked     boolean := false;
--   v_fresh_cutoff timestamptz := now() - interval '10 minutes';
-- begin
--   if not exists (
--     select 1 from public.capsule_members
--     where capsule_id = p_capsule_id and user_id = v_uid and joined_at is not null
--   ) then
--     raise exception 'Not a member of this capsule';
--   end if;
--
--   update public.capsule_members
--     set checkin_lat = p_lat, checkin_lng = p_lng, checkin_at = now()
--     where capsule_id = p_capsule_id and user_id = v_uid;
--
--   select * into v_capsule from public.capsules where id = p_capsule_id;
--
--   select count(*) into v_total
--     from public.capsule_members
--     where capsule_id = p_capsule_id and joined_at is not null;
--
--   select count(*) into v_fresh
--     from public.capsule_members
--     where capsule_id = p_capsule_id and joined_at is not null
--       and checkin_at is not null and checkin_at >= v_fresh_cutoff;
--
--   -- largest distance between any two fresh check-ins
--   select coalesce(max(public._haversine_m(
--            a.checkin_lat, a.checkin_lng, b.checkin_lat, b.checkin_lng)), 0)
--     into v_max_dist
--     from public.capsule_members a
--     join public.capsule_members b on a.capsule_id = b.capsule_id
--     where a.capsule_id = p_capsule_id
--       and a.joined_at is not null and b.joined_at is not null
--       and a.checkin_at >= v_fresh_cutoff and b.checkin_at >= v_fresh_cutoff;
--
--   v_in_range := v_total > 0 and v_fresh = v_total
--                 and v_max_dist <= v_capsule.proximity_radius_m;
--
--   if v_capsule.status = 'active'
--      and v_capsule.unlock_mode in ('proximity', 'both')
--      and v_in_range
--      and (v_capsule.unlock_mode <> 'both' or now() >= v_capsule.unlock_at)
--   then
--     update public.capsules set status = 'unlocked'
--       where id = p_capsule_id and status = 'active';
--     v_unlocked := true;
--   end if;
--
--   return json_build_object(
--     'unlocked',     v_unlocked,
--     'checked_in',   v_fresh,
--     'total',        v_total,
--     'within_range', v_in_range
--   );
-- end;
-- $$;
