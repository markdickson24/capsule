-- Count videos separately in the contribution-activity debounce row, so the
-- dispatch-contribution-activity push can say "24 photos and 33 videos"
-- instead of calling everything a photo.
--
-- photo_count keeps its existing meaning (EVERY media item, photos and
-- videos) — it predates this column and feeds notifications.count, which
-- installed app builds render. video_count is the video subset.
--
-- Additive and default 0: a function deployed before this migration ignores
-- the column, and a row staged before it reads as all photos.

alter table public.contribution_activity_pending
  add column if not exists video_count int not null default 0;

create or replace function public.notify_contribution_activity()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_is_video int := case when new.media_type = 'video' then 1 else 0 end;
begin
  insert into public.contribution_activity_pending as cap
    (capsule_id, uploader_id, photo_count, video_count, last_upload_at)
  values (new.capsule_id, new.uploader_id, 1, v_is_video, now())
  on conflict (capsule_id, uploader_id) do update
    set photo_count = cap.photo_count + 1,
        video_count = cap.video_count + v_is_video,
        last_upload_at = now();
  return new;
end;
$$;

revoke execute on function public.notify_contribution_activity() from public, anon, authenticated;
