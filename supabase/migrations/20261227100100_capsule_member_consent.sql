-- A client could insert anyone as already joined, with any role, including a
-- person who had blocked them, and a member could backdate joined_at. Rows are
-- now corrected or skipped one at a time, so a group batch from an installed app
-- still goes through. A new row also cannot carry a forged check-in. Definer
-- RPCs run as another role and are not touched.

create function public.capsule_member_consent()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if tg_op = 'UPDATE' then
    if old.joined_at is not null then
      new.joined_at := old.joined_at;
    elsif new.joined_at is not null then
      new.joined_at := now();
    end if;
    return new;
  end if;

  -- only check_in writes a check-in; a forged one would count as present
  new.checkin_lat := null;
  new.checkin_lng := null;
  new.checkin_at := null;

  if new.user_id = v_uid then
    if new.joined_at is not null then
      new.joined_at := now();
    end if;
    return new;
  end if;

  -- skipped without an error, so nobody learns they are blocked
  if exists (
    select 1 from public.blocked_users
     where (blocker_id = v_uid and blocked_id = new.user_id)
        or (blocker_id = new.user_id and blocked_id = v_uid)
  ) then
    return null;
  end if;

  new.role := 'contributor';
  if new.joined_at is not null then
    if exists (
      select 1 from public.capsules c
        join public.group_members m on m.group_id = c.group_id
       where c.id = new.capsule_id and m.user_id = new.user_id
    ) then
      new.joined_at := now();
    else
      new.joined_at := null;
    end if;
  end if;
  return new;
end $$;

revoke all on function public.capsule_member_consent() from public, anon, authenticated;

-- "a_" sorts before enforce_member_limit, so skipped rows are never counted.
create trigger a_capsule_member_consent
  before insert on public.capsule_members
  for each row when (current_user in ('authenticated', 'anon'))
  execute function public.capsule_member_consent();

create trigger a_capsule_member_joined_at
  before update of joined_at on public.capsule_members
  for each row when (current_user in ('authenticated', 'anon'))
  execute function public.capsule_member_consent();

-- Rollback:
-- drop trigger a_capsule_member_consent on public.capsule_members;
-- drop trigger a_capsule_member_joined_at on public.capsule_members;
-- drop function public.capsule_member_consent();
