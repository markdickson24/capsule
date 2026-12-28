-- The delete policy on capsule_members read capsules, whose select policy reads
-- capsule_members, so every client delete failed with 42P17: owners could not
-- remove anyone and invitees could not decline. The owner test now goes through
-- a definer function. Who may delete is unchanged.

create function public.is_capsule_owner(p_capsule_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.capsules where id = p_capsule_id and owner_id = (select auth.uid())
  );
$$;

-- anon too: the policy is TO public, so anon evaluates it.
revoke all on function public.is_capsule_owner(uuid) from public;
grant execute on function public.is_capsule_owner(uuid) to authenticated, anon;

alter policy capsule_members_delete on public.capsule_members
  using (
    role <> 'owner'
    and (
      public.is_capsule_owner(capsule_id)
      or (user_id = (select auth.uid()) and joined_at is null)
    )
  );

-- Rollback:
-- alter policy capsule_members_delete on public.capsule_members
--   using ((capsule_id in (select capsules.id from public.capsules where capsules.owner_id = (select auth.uid())))
--     or (user_id = (select auth.uid()) and joined_at is null));
-- drop function public.is_capsule_owner(uuid);
