-- After a forced sign-out the next account on a phone registers the same push token, so the phone
-- gets both people's pushes. Registering a token now clears it from every other account.
-- Existing duplicates are left alone here; the next registration of that token heals them.

create function public.release_push_token()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.users set push_token = null
   where push_token = new.push_token and id <> new.id;
  return null;
end;
$$;
revoke execute on function public.release_push_token() from public, anon, authenticated;

create index idx_users_push_token on public.users (push_token) where push_token is not null;

-- Fires on a re-registration of the same token too. The nulling update does not refire it.
create trigger trg_release_push_token
after insert or update of push_token on public.users
for each row when (new.push_token is not null)
execute function public.release_push_token();

-- Rollback:
-- drop trigger trg_release_push_token on public.users;
-- drop function public.release_push_token();
-- drop index public.idx_users_push_token;
