-- Storage only deletes objects the caller can also SELECT. While a surprise
-- capsule is locked its owner could read just the CURRENT cover, so replacing
-- one left the old blob behind. Covers only: sealed media stays unreadable.
drop policy if exists "Owners can read their capsule covers" on storage.objects;
create policy "Owners can read their capsule covers"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'capsule-media'
    and (storage.foldername(name))[2] = 'cover'
    and exists (
      select 1 from public.capsules c
       where c.id::text = (storage.foldername(objects.name))[1]
         and c.owner_id = (select auth.uid())
    )
  );
