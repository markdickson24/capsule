-- Any member or pending invitee could read everyone's check-in coordinates.
-- Select on capsule_members is now granted per column, without checkin_lat and
-- checkin_lng. A column added later needs its own grant select.

revoke select on public.capsule_members from anon, authenticated;

do $$
declare
  cols text;
begin
  select string_agg(quote_ident(attname), ', ' order by attnum) into cols
    from pg_attribute
   where attrelid = 'public.capsule_members'::regclass and attnum > 0 and not attisdropped
     and attname not in ('checkin_lat', 'checkin_lng');
  execute format('grant select (%s) on public.capsule_members to authenticated, anon', cols);
end $$;

-- Rollback:
-- revoke select on public.capsule_members from anon, authenticated;
-- grant select on public.capsule_members to anon, authenticated;
