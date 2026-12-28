-- The policies on capsules, capsule_members and media (SELECT) exactly as
-- pg_policies showed them in production on 2026-12-27. Tests load these instead
-- of a simplified stand-in: a simplified capsules policy once hid the 42P17
-- recursion that broke every client DELETE on capsule_members.
do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public'
     and (tablename in ('capsules', 'capsule_members') or (tablename = 'media' and cmd = 'SELECT')) loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

create policy "Members can view capsules they belong to" on public.capsules for select using (EXISTS (SELECT 1 FROM capsule_members WHERE ((capsule_members.capsule_id = capsules.id) AND (capsule_members.user_id = (SELECT auth.uid() AS uid)))));
create policy "Owners can update their capsules" on public.capsules for update using ((SELECT auth.uid() AS uid) = owner_id);
create policy "Owners can delete their capsules" on public.capsules for delete using ((SELECT auth.uid() AS uid) = owner_id);
create policy capsule_members_select on public.capsule_members for select using (capsule_id IN (SELECT get_my_capsule_ids() AS get_my_capsule_ids));
create policy capsule_members_update on public.capsule_members for update using (user_id = (SELECT auth.uid() AS uid));
create policy capsule_members_insert on public.capsule_members for insert with check (can_insert_capsule_member(capsule_id, user_id) AND ((user_id <> (SELECT auth.uid() AS uid)) OR (role = 'contributor'::text)));
create policy capsule_members_delete on public.capsule_members for delete using ((capsule_id IN (SELECT capsules.id FROM capsules WHERE (capsules.owner_id = (SELECT auth.uid() AS uid)))) OR ((user_id = (SELECT auth.uid() AS uid)) AND (joined_at IS NULL)));
create policy "Members can view media in unlocked capsules" on public.media for select using (EXISTS (SELECT 1 FROM (capsules c JOIN capsule_members cm ON ((cm.capsule_id = c.id))) WHERE ((c.id = media.capsule_id) AND (cm.user_id = (SELECT auth.uid() AS uid)) AND (cm.joined_at IS NOT NULL) AND ((c.status = 'unlocked'::text) OR ((cm.role = ANY (ARRAY['owner'::text, 'contributor'::text])) AND (NOT c.owner_preview_locked))))));
create policy "Group owners can view media early" on public.media for select to authenticated using (is_early_look_owner(capsule_id));
