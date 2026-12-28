-- Friendships could be inserted already accepted, an addressee could rewrite requester_id while
-- accepting, a friend_request alert stayed unread after the request was gone (its X then unfriended),
-- and a blocked person could still raise one. New rows must be pending, only status is updatable,
-- alerts are marked read with their request, and a blocked sender raises none.
-- No existing row is changed. To list suspicious friendships (read only):
--   select * from public.friendships where status = 'accepted' and responded_at is null;

alter policy "Send friend request" on public.friendships
  with check ((select auth.uid()) = requester_id and status = 'pending');

revoke update on public.friendships from anon, authenticated;
grant update (status) on public.friendships to authenticated;

create function public.close_friend_request_alert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.notifications set read_at = now()
   where type = 'friend_request' and read_at is null
     and user_id = old.addressee_id and actor_id = old.requester_id;
  return null;
end;
$$;
revoke execute on function public.close_friend_request_alert() from public, anon, authenticated;

create trigger trg_close_friend_request_alert
after delete or update of status on public.friendships
for each row execute function public.close_friend_request_alert();

-- The request itself is still stored: the blocked person must not be able to tell.
create or replace function public.notify_on_friend_request()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'pending' and not exists (
    select 1 from public.blocked_users b
     where b.blocker_id = new.addressee_id and b.blocked_id = new.requester_id
  ) then
    insert into public.notifications (user_id, actor_id, type, capsule_id)
    values (new.addressee_id, new.requester_id, 'friend_request', null);
  end if;
  return new;
end;
$$;

-- Rollback:
-- alter policy "Send friend request" on public.friendships
--   with check ((select auth.uid()) = requester_id);
-- revoke update (status) on public.friendships from authenticated;
-- grant update on public.friendships to anon, authenticated;
-- drop trigger trg_close_friend_request_alert on public.friendships;
-- drop function public.close_friend_request_alert();
-- create or replace function public.notify_on_friend_request()
-- returns trigger language plpgsql security definer set search_path = public as $$
-- begin
--   if new.status = 'pending' then
--     insert into public.notifications (user_id, actor_id, type, capsule_id)
--     values (new.addressee_id, new.requester_id, 'friend_request', null);
--   end if;
--   return new;
-- end;
-- $$;
