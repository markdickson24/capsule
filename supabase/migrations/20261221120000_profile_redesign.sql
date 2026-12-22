-- Profile redesign: own-profile section switches, and shared-capsule counts for
-- the Friends list. Additive; older installed builds are unaffected.
alter table public.users
  add column if not exists show_sealed_countdown boolean not null default true,
  add column if not exists show_memories_timeline boolean not null default true;
grant select (show_sealed_countdown, show_memories_timeline) on public.users to authenticated;
grant update (show_sealed_countdown, show_memories_timeline) on public.users to authenticated;

-- SECURITY INVOKER: existing RLS decides what is visible.
create or replace function public.friend_shared_capsules()
returns table (friend_id uuid, shared_count integer, thumbnail_key text)
language sql stable security invoker set search_path = public as $$
  with me as (select auth.uid() as id),
  friends as (
    select case when f.requester_id = me.id then f.addressee_id else f.requester_id end as id
    from friendships f, me
    where f.status = 'accepted' and me.id in (f.requester_id, f.addressee_id)
  ),
  mine as (
    select c.id from capsule_members cm
    join capsules c on c.id = cm.capsule_id
    where cm.user_id = (select id from me) and cm.joined_at is not null and c.status = 'unlocked'
  ),
  shared as (
    select cm.user_id as friend_id, cm.capsule_id
    from capsule_members cm
    where cm.user_id in (select id from friends)
      and cm.capsule_id in (select id from mine)
      and cm.joined_at is not null
  )
  select s.friend_id, count(distinct s.capsule_id)::int,
    (select m.thumbnail_key from media m
     where m.capsule_id in (select s2.capsule_id from shared s2 where s2.friend_id = s.friend_id)
       and m.thumbnail_key is not null
       and not exists (select 1 from blocked_users b
                       where b.blocker_id = (select id from me) and b.blocked_id = m.uploader_id)
     order by m.uploaded_at desc limit 1)
  from shared s group by s.friend_id;
$$;
revoke all on function public.friend_shared_capsules() from public, anon;
grant execute on function public.friend_shared_capsules() to authenticated;
