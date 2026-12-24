-- UNAPPLIED until approved. The join card shows when a capsule opens and whether
-- it has a cover. Installed app builds and netlify/edge-functions/join.ts read
-- columns by name and ignore the new ones.
--
-- A new return type needs DROP + CREATE, which silently RESETS THE FUNCTION ACL,
-- so the grants at the end are mandatory. `anon` is the only role the public
-- /join/* page can authenticate as. One transaction, so no caller ever finds the
-- function missing.
--
-- The cover's storage path is deliberately not returned: the join-cover edge
-- function signs it. A proximity capsule's unlock_at is a placeholder, so it is
-- returned as null.

begin;

drop function if exists public.capsule_join_preview(uuid);

create function public.capsule_join_preview(p_capsule_id uuid)
returns table (
  id uuid,
  title text,
  owner_name text,
  owner_avatar text,
  member_count bigint,
  already_member boolean,
  is_pending boolean,
  unlock_at timestamptz,
  unlock_mode text,
  is_open boolean,
  has_cover boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    c.id,
    c.title,
    u.display_name,
    u.avatar_url,
    (select count(*) from public.capsule_members m
       where m.capsule_id = c.id and m.joined_at is not null),
    -- Joined for real. Pending no longer counts.
    exists (select 1 from public.capsule_members m2
       where m2.capsule_id = c.id
         and m2.user_id = auth.uid()
         and m2.joined_at is not null),
    -- Invited but never accepted — the client turns this into an UPDATE.
    exists (select 1 from public.capsule_members m3
       where m3.capsule_id = c.id
         and m3.user_id = auth.uid()
         and m3.joined_at is null),
    case when c.unlock_mode = 'proximity' then null else c.unlock_at end,
    c.unlock_mode,
    c.status = 'unlocked',
    c.cover_key is not null
  from public.capsules c
  join public.users u on u.id = c.owner_id
  where c.id = p_capsule_id;
$$;

revoke all on function public.capsule_join_preview(uuid) from public;
grant execute on function public.capsule_join_preview(uuid) to anon;
grant execute on function public.capsule_join_preview(uuid) to authenticated;
grant execute on function public.capsule_join_preview(uuid) to service_role;

commit;
