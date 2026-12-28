-- No reaction alert from someone the uploader blocked.
--
-- The live notify_on_reaction was made outside the migrations. BEFORE APPLYING,
-- compare with
--   select pg_get_functiondef('public.notify_on_reaction()'::regprocedure);
-- and carry over anything extra.
create or replace function public.notify_on_reaction()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uploader_id uuid;
  v_capsule_id uuid;
begin
  select uploader_id, capsule_id into v_uploader_id, v_capsule_id
    from public.media where id = new.media_id;

  if v_uploader_id is not null and v_uploader_id != new.user_id
     and not exists (select 1 from public.blocked_users
                      where blocker_id = v_uploader_id and blocked_id = new.user_id) then
    insert into public.notifications (user_id, capsule_id, type, sent_at)
    values (v_uploader_id, v_capsule_id, 'reaction', now());
  end if;
  return new;
end;
$$;
revoke all on function public.notify_on_reaction() from public, anon, authenticated;
