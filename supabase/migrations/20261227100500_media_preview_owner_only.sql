-- With surprise mode off, every joined contributor could read the photos of a
-- sealed capsule. Only the capsule owner may preview, in the media rows and the files.
-- The early look check in the file policy also scanned every capsule for each file;
-- it now narrows to the caller's own group capsules first.

alter policy "Members can view media in unlocked capsules" on public.media
  using (
    exists (
      select 1 from public.capsules c
      join public.capsule_members cm on cm.capsule_id = c.id
      where c.id = media.capsule_id
        and cm.user_id = (select auth.uid())
        and cm.joined_at is not null
        and (
          c.status = 'unlocked'
          or (c.owner_id = (select auth.uid()) and not c.owner_preview_locked)
        )
    )
  );

-- Folder names are compared as text: casting a non-uuid folder would break every read.
alter policy "Members can read their capsule media" on storage.objects
  using (
    bucket_id = 'capsule-media'
    and (
      exists (
        select 1
        from public.capsules c
        join public.capsule_members cm on cm.capsule_id = c.id
        where (c.id)::text = (storage.foldername(objects.name))[1]
          and cm.user_id = (select auth.uid())
          and cm.joined_at is not null
          and (
            c.status = 'unlocked'
            or (c.owner_id = (select auth.uid()) and not c.owner_preview_locked)
          )
      )
      or exists (
        select 1 from public.capsules c
        where (c.id)::text = (storage.foldername(objects.name))[1]
          and c.owner_id = (select auth.uid())
          and c.group_id is not null
          and public.is_early_look_owner(c.id)
      )
    )
  );

-- Rollback:
-- alter policy "Members can view media in unlocked capsules" on public.media
--   using (
--     exists (
--       select 1 from public.capsules c
--       join public.capsule_members cm on cm.capsule_id = c.id
--       where c.id = media.capsule_id
--         and cm.user_id = (select auth.uid())
--         and cm.joined_at is not null
--         and (
--           c.status = 'unlocked'
--           or (cm.role in ('owner', 'contributor') and not c.owner_preview_locked)
--         )
--     )
--   );
-- alter policy "Members can read their capsule media" on storage.objects
--   using (
--     bucket_id = 'capsule-media'
--     and (
--       exists (
--         select 1
--         from public.capsules c
--         join public.capsule_members cm on cm.capsule_id = c.id
--         where (c.id)::text = (storage.foldername(objects.name))[1]
--           and cm.user_id = (select auth.uid())
--           and cm.joined_at is not null
--           and (
--             c.status = 'unlocked'
--             or (cm.role in ('owner', 'contributor') and not c.owner_preview_locked)
--           )
--       )
--       or exists (
--         select 1 from public.capsules c
--         where (c.id)::text = (storage.foldername(objects.name))[1]
--           and public.is_early_look_owner(c.id)
--       )
--     )
--   );
