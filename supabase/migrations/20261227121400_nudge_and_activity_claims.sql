-- Upload nudges and "new photos" pushes in small batches. A run used to stamp or
-- delete everything first and send at the end, so a killed run lost it all.
-- Additive: the deployed functions keep working until redeployed.

-- Still used by the deployed contribution-nudges. No nudge before uploads open.
create or replace function public.claim_contribution_nudge_tier(p_tier text)
returns table (user_id uuid, capsule_id uuid, capsule_title text, effective_deadline timestamptz)
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_window interval := case p_tier when '7d' then interval '7 days' when '3d' then interval '3 days'
                                   when '1d' then interval '1 day' end;
begin
  if v_window is null then
    raise exception 'claim_contribution_nudge_tier: invalid tier %', p_tier;
  end if;

  return query
    with due as (
      select cm.id,
             c.title,
             coalesce(c.contribution_lock_at, case when c.unlock_mode in ('time', 'both') then c.unlock_at end) as deadline
      from public.capsule_members cm
      join public.capsules c on c.id = cm.capsule_id
      where cm.joined_at is not null
        and cm.role in ('owner', 'contributor')
        and case p_tier when '7d' then cm.contribution_nudge_7d_sent_at
                        when '3d' then cm.contribution_nudge_3d_sent_at
                        else cm.contribution_nudge_1d_sent_at end is null
        and c.status = 'active'
        and (c.contribution_start_at is null or now() >= c.contribution_start_at)
        -- a null deadline fails both comparisons
        and now() < coalesce(c.contribution_lock_at, case when c.unlock_mode in ('time', 'both') then c.unlock_at end)
        and coalesce(c.contribution_lock_at, case when c.unlock_mode in ('time', 'both') then c.unlock_at end) <= now() + v_window
        and not exists (select 1 from public.media m where m.capsule_id = c.id and m.uploader_id = cm.user_id)
      limit 500
      for update of cm skip locked
    )
    update public.capsule_members cm
    set contribution_nudge_7d_sent_at = case when p_tier = '7d' then now() else cm.contribution_nudge_7d_sent_at end,
        contribution_nudge_3d_sent_at = case when p_tier = '3d' then now() else cm.contribution_nudge_3d_sent_at end,
        contribution_nudge_1d_sent_at = case when p_tier = '1d' then now() else cm.contribution_nudge_1d_sent_at end
    from due
    where cm.id = due.id
    returning cm.user_id, cm.capsule_id, due.title, due.deadline;
end;
$$;

-- One nudge a member a run: every tier that is due is stamped together.
create or replace function public.claim_contribution_nudges(p_limit int default 500)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_result jsonb;
begin
  with due as materialized (
    select cm.id, cm.user_id, cm.capsule_id, c.title,
           coalesce(c.contribution_lock_at, case when c.unlock_mode in ('time', 'both') then c.unlock_at end) as deadline
      from public.capsule_members cm
      join public.capsules c on c.id = cm.capsule_id
      where cm.joined_at is not null
        and cm.role in ('owner', 'contributor')
        and c.status = 'active'
        and (c.contribution_start_at is null or now() >= c.contribution_start_at)
        -- a null deadline fails every comparison
        and now() < coalesce(c.contribution_lock_at, case when c.unlock_mode in ('time', 'both') then c.unlock_at end)
        and (
          (cm.contribution_nudge_7d_sent_at is null and coalesce(c.contribution_lock_at, case when c.unlock_mode in ('time', 'both') then c.unlock_at end) <= now() + interval '7 days')
          or (cm.contribution_nudge_3d_sent_at is null and coalesce(c.contribution_lock_at, case when c.unlock_mode in ('time', 'both') then c.unlock_at end) <= now() + interval '3 days')
          or (cm.contribution_nudge_1d_sent_at is null and coalesce(c.contribution_lock_at, case when c.unlock_mode in ('time', 'both') then c.unlock_at end) <= now() + interval '1 day')
        )
        and not exists (select 1 from public.media m where m.capsule_id = c.id and m.uploader_id = cm.user_id)
      limit p_limit
      for no key update of cm skip locked
  ), stamped as (
    update public.capsule_members cm set
      contribution_nudge_7d_sent_at = coalesce(cm.contribution_nudge_7d_sent_at,
        case when d.deadline <= now() + interval '7 days' then now() end),
      contribution_nudge_3d_sent_at = coalesce(cm.contribution_nudge_3d_sent_at,
        case when d.deadline <= now() + interval '3 days' then now() end),
      contribution_nudge_1d_sent_at = coalesce(cm.contribution_nudge_1d_sent_at,
        case when d.deadline <= now() + interval '1 day' then now() end)
      from due d
     where cm.id = d.id
  ), counts as materialized (
    select m.capsule_id, m.uploader_id, count(*)::int as n
      from public.media m
     where m.capsule_id in (select capsule_id from due)
     group by m.capsule_id, m.uploader_id
  ), picked as materialized (
    select d.*, top.uploader_id as top_id, top.n as top_count, u.display_name as top_name
      from due d
      left join lateral (
        select k.uploader_id, k.n from counts k
         where k.capsule_id = d.capsule_id
           and not exists (select 1 from public.blocked_users b
                            where b.blocker_id = d.user_id and b.blocked_id = k.uploader_id)
         order by k.n desc, k.uploader_id
         limit 1
      ) top on true
      left join public.users u on u.id = top.uploader_id
  ), alerts as (
    insert into public.notifications (user_id, capsule_id, actor_id, type, count, pushed_at)
    select user_id, capsule_id, top_id, 'contribution_nudge', top_count, now() from picked
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'user_id', p.user_id, 'token', r.push_token, 'capsule_id', p.capsule_id, 'title', p.title,
      'deadline', p.deadline, 'top_name', p.top_name, 'top_count', p.top_count)), '[]')
    into v_result
    from picked p
    join public.users r on r.id = p.user_id;
  return v_result;
end $$;

-- Takes debounced uploads, oldest first. A row nobody hears about still comes
-- back (with no members), so the caller's loop does not stop early.
create or replace function public.claim_contribution_activity(p_limit int default 100)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_result jsonb;
begin
  with due as materialized (
    select capsule_id, uploader_id from public.contribution_activity_pending
     where last_upload_at <= now() - interval '2 minutes'
     order by last_upload_at
     limit p_limit
     for update skip locked
  ), taken as (
    delete from public.contribution_activity_pending p
     using due d
     where p.capsule_id = d.capsule_id and p.uploader_id = d.uploader_id
    returning p.capsule_id, p.uploader_id, p.photo_count, p.video_count, p.last_upload_at
  ), recipients as materialized (
    select t.capsule_id, t.uploader_id, t.photo_count, cm.user_id
      from taken t
      join public.capsule_members cm on cm.capsule_id = t.capsule_id
     where cm.joined_at is not null
       and cm.user_id <> t.uploader_id
       and not exists (select 1 from public.blocked_users b
                        where b.blocker_id = cm.user_id and b.blocked_id = t.uploader_id)
  ), alerts as (
    insert into public.notifications (user_id, capsule_id, actor_id, type, count, pushed_at)
    select user_id, capsule_id, uploader_id, 'contribution_activity', photo_count, now() from recipients
  ), members as (
    select r.capsule_id, r.uploader_id,
           jsonb_agg(jsonb_build_object('user_id', r.user_id, 'token', u.push_token)) as list
      from recipients r
      join public.users u on u.id = r.user_id
     group by r.capsule_id, r.uploader_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'capsule_id', t.capsule_id, 'title', c.title, 'uploader_name', u.display_name,
      'photo_count', t.photo_count, 'video_count', t.video_count,
      'members', coalesce(m.list, '[]')) order by t.last_upload_at), '[]')
    into v_result
    from taken t
    join public.capsules c on c.id = t.capsule_id
    left join public.users u on u.id = t.uploader_id
    left join members m on m.capsule_id = t.capsule_id and m.uploader_id = t.uploader_id;
  return v_result;
end $$;

revoke all on function public.claim_contribution_nudge_tier(text) from public, anon, authenticated;
revoke all on function public.claim_contribution_nudges(int) from public, anon, authenticated;
revoke all on function public.claim_contribution_activity(int) from public, anon, authenticated;
grant execute on function public.claim_contribution_nudge_tier(text) to service_role;
grant execute on function public.claim_contribution_nudges(int) to service_role;
grant execute on function public.claim_contribution_activity(int) to service_role;

-- The cron fires only when the claim would find someone.
select cron.schedule(
  'contribution-nudges',
  '* * * * *',
  $cron$
    select net.http_post(
      url := 'https://ezxxvvmesegegkdeniri.supabase.co/functions/v1/contribution-nudges',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (
          select decrypted_secret
            from vault.decrypted_secrets
           where name = 'cron_unlock_capsules_secret'
        )
      ),
      body := '{}'::jsonb
    )
    where exists (
      select 1
      from public.capsule_members cm
      join public.capsules c on c.id = cm.capsule_id
      where cm.joined_at is not null
        and cm.role in ('owner', 'contributor')
        and c.status = 'active'
        and (c.contribution_start_at is null or now() >= c.contribution_start_at)
        and now() < coalesce(c.contribution_lock_at, case when c.unlock_mode in ('time', 'both') then c.unlock_at end)
        and (
          (cm.contribution_nudge_7d_sent_at is null and coalesce(c.contribution_lock_at, case when c.unlock_mode in ('time', 'both') then c.unlock_at end) <= now() + interval '7 days')
          or (cm.contribution_nudge_3d_sent_at is null and coalesce(c.contribution_lock_at, case when c.unlock_mode in ('time', 'both') then c.unlock_at end) <= now() + interval '3 days')
          or (cm.contribution_nudge_1d_sent_at is null and coalesce(c.contribution_lock_at, case when c.unlock_mode in ('time', 'both') then c.unlock_at end) <= now() + interval '1 day')
        )
        and not exists (select 1 from public.media m where m.capsule_id = c.id and m.uploader_id = cm.user_id)
    );
  $cron$
);
