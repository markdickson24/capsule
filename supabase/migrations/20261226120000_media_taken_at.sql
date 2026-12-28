-- When a photo or video was taken, which can be days before it is uploaded.
-- Null for everything uploaded before this and whenever the date can't be read;
-- readers fall back to uploaded_at. Builds that never send it keep working.
--
-- No grants: SELECT and INSERT on media are table-wide, so they already cover
-- the new column. UPDATE is column-granted (caption only), so clients can't
-- change it afterwards, which is intended.
alter table public.media add column if not exists taken_at timestamptz;
