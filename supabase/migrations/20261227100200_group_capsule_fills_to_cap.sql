-- A group bigger than the capsule's member cap lost the whole insert batch, so
-- nobody was added. Group members now fill the capsule up to the cap and the
-- rest are skipped. Direct invites and self-joins into a full capsule still fail.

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
    -- a group batch fills the free places and leaves the rest out
    if new.joined_at is not null and new.user_id is distinct from (select auth.uid())
       and exists (
         select 1 from public.capsules c
           join public.group_members m on m.group_id = c.group_id
          where c.id = new.capsule_id and m.user_id = new.user_id
       ) then
      return null;
    end if;
    raise exception 'MEMBER_LIMIT_REACHED';
  end if;
  return new;
end $$;

-- Rollback:
-- create or replace function public.enforce_member_limit()
-- returns trigger language plpgsql security definer set search_path to '' as $$
-- declare
--   v_owner uuid;
--   v_cap int;
--   v_count int;
-- begin
--   if coalesce((select auth.role()), '') not in ('authenticated', 'anon') then
--     return new;
--   end if;
--   select owner_id into v_owner from public.capsules where id = new.capsule_id;
--   if new.user_id = v_owner then
--     return new;
--   end if;
--   perform pg_advisory_xact_lock(hashtextextended('enforce_member_limit:' || new.capsule_id::text, 0));
--   v_cap := public._capsule_member_cap(new.capsule_id);
--   select count(*) into v_count from public.capsule_members where capsule_id = new.capsule_id;
--   if v_count >= v_cap then
--     raise exception 'MEMBER_LIMIT_REACHED';
--   end if;
--   return new;
-- end $$;
