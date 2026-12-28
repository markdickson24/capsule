-- Award pushes: claimed in batches, results before suggestions, and a limit on
-- suggestion alerts. Additive: the deployed function keeps working.

create index if not exists idx_notifications_award_unpushed
  on public.notifications (sent_at)
  where pushed_at is null
    and type in ('superlative_suggested', 'superlative_closing_soon', 'superlative_won');

-- A member hears about at most 10 suggestions per capsule per hour. The rest are
-- skipped silently, so installed apps see no new error. Once per statement: a
-- check per row took minutes for a large insert into a large capsule.
create or replace function public.notify_on_superlative_suggested()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (user_id, capsule_id, type)
  select w.user_id, w.capsule_id, 'superlative_suggested'
    from (
      select cm.user_id, a.capsule_id, count(*) as added
        from added_categories a
        join public.capsule_members cm
          on cm.capsule_id = a.capsule_id
         and cm.joined_at is not null
         and cm.user_id <> a.suggested_by
       where not a.is_default
       group by cm.user_id, a.capsule_id
    ) w
   cross join lateral generate_series(1, least(w.added, 10 - (
      select count(*) from public.notifications n
       where n.user_id = w.user_id and n.capsule_id = w.capsule_id
         and n.type = 'superlative_suggested' and n.sent_at > now() - interval '1 hour')));
  return null;
end;
$$;

revoke all on function public.notify_on_superlative_suggested() from public, anon, authenticated;

drop trigger if exists superlative_category_notify_suggested on public.superlative_categories;
create trigger superlative_category_notify_suggested
after insert on public.superlative_categories
referencing new table as added_categories
for each statement execute function public.notify_on_superlative_suggested();

-- "2 hours left" only where there is something to vote on and voting lasts
-- longer than that.
create or replace function public.dispatch_superlative_closing_soon()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  for v_id in
    select id from public.capsules
     where superlative_voting_closes_at is not null
       and superlative_closing_soon_sent_at is null
       and now() >= superlative_voting_closes_at - interval '2 hours'
       and now() <  superlative_voting_closes_at
  loop
    insert into public.notifications (user_id, capsule_id, type)
    select cm.user_id, v_id, 'superlative_closing_soon'
      from public.capsule_members cm
      join public.capsules c on c.id = cm.capsule_id
     where cm.capsule_id = v_id
       and cm.joined_at is not null
       and coalesce(c.superlative_voting_closes_at - c.unlocked_at > interval '2 hours', true)
       and exists (select 1 from public.superlative_categories s
                    where s.capsule_id = v_id and s.status = 'live');

    update public.capsules
       set superlative_closing_soon_sent_at = now()
     where id = v_id;
  end loop;
end;
$$;

revoke all on function public.dispatch_superlative_closing_soon() from public, anon, authenticated;

-- Stamped before sending, so a run that dies loses one batch and repeats nothing.
create or replace function public.claim_award_pushes(p_limit int default 500)
returns jsonb
language sql security definer set search_path = ''
as $$
  with closing as materialized (
    select id, 1 as rank, sent_at from public.notifications
     where pushed_at is null and type = 'superlative_closing_soon'
     order by sent_at limit p_limit
     for no key update skip locked
  ), won as materialized (
    select id, 2 as rank, sent_at from public.notifications
     where pushed_at is null and type = 'superlative_won'
     order by sent_at limit p_limit
     for no key update skip locked
  ), suggested as materialized (
    select id, 3 as rank, sent_at from public.notifications
     where pushed_at is null and type = 'superlative_suggested'
     order by sent_at limit p_limit
     for no key update skip locked
  ), due as (
    select id, rank, sent_at
      from (select * from closing union all select * from won union all select * from suggested) a
     order by rank, sent_at
     limit p_limit
  ), stamped as (
    update public.notifications n set pushed_at = now()
      from due where n.id = due.id
    returning n.user_id, n.capsule_id, n.type, due.rank, due.sent_at
  )
  select jsonb_build_object(
    'claimed', count(*),
    'pushes', coalesce(jsonb_agg(jsonb_build_object(
          'user_id', s.user_id, 'token', u.push_token, 'capsule_id', s.capsule_id,
          'type', s.type, 'title', c.title) order by s.rank, s.sent_at)
        filter (where u.push_token is not null
          and (s.type <> 'superlative_closing_soon' or coalesce(c.superlative_voting_closes_at > now(), false))),
      '[]'))
    from stamped s
    join public.users u on u.id = s.user_id
    left join public.capsules c on c.id = s.capsule_id;
$$;

revoke all on function public.claim_award_pushes(int) from public, anon, authenticated;
grant execute on function public.claim_award_pushes(int) to service_role;
