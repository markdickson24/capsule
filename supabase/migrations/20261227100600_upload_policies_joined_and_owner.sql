-- An invited person who never accepted could upload, and the capsule owner was
-- refused after the uploads deadline although the app offers it to them.
-- Uploading now needs an accepted membership; the owner is exempt from the deadline.
-- The start date still applies to everyone.

alter policy "Contributors can upload media" on public.media
  with check (
    (select auth.uid()) = uploader_id
    and exists (
      select 1 from public.capsules c
      join public.capsule_members cm on cm.capsule_id = c.id
      where c.id = media.capsule_id
        and cm.user_id = (select auth.uid())
        and cm.joined_at is not null
        and cm.role = any (array['owner', 'contributor'])
        and (c.owner_id = (select auth.uid()) or c.contribution_lock_at is null or now() < c.contribution_lock_at)
        and (c.contribution_start_at is null or now() >= c.contribution_start_at)
    )
  );

alter policy "Contributors can upload to their capsules" on storage.objects
  with check (
    bucket_id = 'capsule-media'
    and exists (
      select 1 from public.capsules c
      join public.capsule_members cm on cm.capsule_id = c.id
      where (c.id)::text = (storage.foldername(objects.name))[1]
        and cm.user_id = (select auth.uid())
        and cm.joined_at is not null
        and cm.role = any (array['owner', 'contributor'])
        and (c.owner_id = (select auth.uid()) or c.contribution_lock_at is null or now() < c.contribution_lock_at)
        and (c.contribution_start_at is null or now() >= c.contribution_start_at)
    )
  );

-- Rollback:
-- alter policy "Contributors can upload media" on public.media
--   with check (
--     (select auth.uid()) = uploader_id
--     and exists (
--       select 1 from public.capsules c
--       join public.capsule_members cm on cm.capsule_id = c.id
--       where c.id = media.capsule_id
--         and cm.user_id = (select auth.uid())
--         and cm.role = any (array['owner', 'contributor'])
--         and (c.contribution_lock_at is null or now() < c.contribution_lock_at)
--         and (c.contribution_start_at is null or now() >= c.contribution_start_at)
--     )
--   );
-- alter policy "Contributors can upload to their capsules" on storage.objects
--   with check (
--     bucket_id = 'capsule-media'
--     and exists (
--       select 1 from public.capsules c
--       join public.capsule_members cm on cm.capsule_id = c.id
--       where (c.id)::text = (storage.foldername(objects.name))[1]
--         and cm.user_id = (select auth.uid())
--         and cm.role = any (array['owner', 'contributor'])
--         and (c.contribution_lock_at is null or now() < c.contribution_lock_at)
--         and (c.contribution_start_at is null or now() >= c.contribution_start_at)
--     )
--   );
