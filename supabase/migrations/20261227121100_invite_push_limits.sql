-- Invite pushes: limits that survive deleting the member row or the capsule,
-- and nothing from someone you blocked.

-- One row per push sent. No FK on capsule_id: the log must outlive the capsule.
create table public.invite_push_log (
  id bigint generated always as identity primary key,
  inviter_id uuid not null references public.users on delete cascade,
  invitee_id uuid not null references public.users on delete cascade,
  capsule_id uuid not null,
  sent_at timestamptz not null default now()
);
create index on public.invite_push_log (inviter_id, sent_at);
create index on public.invite_push_log (invitee_id, inviter_id, sent_at);
create index on public.invite_push_log (capsule_id, invitee_id, sent_at);
alter table public.invite_push_log enable row level security;
revoke all on public.invite_push_log from anon, authenticated;

create function public.claim_invite_push(p_inviter uuid, p_capsule_id uuid, p_invitee uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_title text;
  v_group_id uuid;
  v_group_name text;
  v_token text;
  v_inviter_name text;
  v_hour int;
  v_day int;
begin
  select c.title, c.group_id, g.name into v_title, v_group_id, v_group_name
    from public.capsules c
    left join public.groups g on g.id = c.group_id
   where c.id = p_capsule_id and c.owner_id = p_inviter;
  if not found then
    return jsonb_build_object('status', 'forbidden');
  end if;

  -- One claim at a time per inviter, so parallel calls count each other.
  perform pg_advisory_xact_lock(hashtextextended('invite_push:' || p_inviter::text, 0));

  -- A group capsule joins people outright; a direct invite is still pending.
  perform 1 from public.capsule_members
   where capsule_id = p_capsule_id and user_id = p_invitee and invite_pushed_at is null
     and (joined_at is not null) = (v_group_id is not null)
     for no key update;
  if not found then
    return jsonb_build_object('status', 'skip');
  end if;

  select count(*) filter (where sent_at > now() - interval '1 hour'), count(*)
    into v_hour, v_day
    from public.invite_push_log
   where inviter_id = p_inviter and sent_at > now() - interval '24 hours';
  if v_hour >= 500 or v_day >= 1000 then
    return jsonb_build_object('status', 'limited');
  end if;

  if exists (select 1 from public.invite_push_log
              where capsule_id = p_capsule_id and invitee_id = p_invitee
                and sent_at > now() - interval '24 hours')
     or (select count(*) from public.invite_push_log
          where inviter_id = p_inviter and invitee_id = p_invitee
            and sent_at > now() - interval '24 hours') >= 5 then
    return jsonb_build_object('status', 'skip');
  end if;

  update public.capsule_members set invite_pushed_at = now()
   where capsule_id = p_capsule_id and user_id = p_invitee;

  -- Someone who blocked the inviter is treated exactly like someone with no push
  -- token, the stamp included: the inviter can read that column.
  select push_token into v_token from public.users
   where id = p_invitee
     and not exists (select 1 from public.blocked_users
                      where blocker_id = p_invitee and blocked_id = p_inviter);
  if coalesce(v_token, '') = '' then
    return jsonb_build_object('status', 'skip');
  end if;
  select display_name into v_inviter_name from public.users where id = p_inviter;

  insert into public.invite_push_log (inviter_id, invitee_id, capsule_id)
  values (p_inviter, p_invitee, p_capsule_id);

  return jsonb_build_object('status', 'send', 'token', v_token, 'title', v_title,
    'group_name', v_group_name, 'is_group', v_group_id is not null, 'inviter_name', v_inviter_name);
end;
$$;
revoke all on function public.claim_invite_push(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_invite_push(uuid, uuid, uuid) to service_role;

-- From 20261224120000_groups_rework.sql, plus the block check.
create or replace function public.notify_on_invite()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_group_id uuid;
  v_owner_id uuid;
  v_from_schedule boolean;
begin
  -- Silently: the inviter must not learn about the block.
  if exists (select 1 from public.capsules c
               join public.blocked_users b on b.blocked_id = c.owner_id
              where c.id = new.capsule_id and b.blocker_id = new.user_id) then
    return new;
  end if;

  if new.role != 'owner' and new.joined_at is null then
    insert into public.notifications (user_id, capsule_id, type, sent_at)
    values (new.user_id, new.capsule_id, 'invite', now());
  elsif new.role != 'owner' and new.joined_at is not null then
    select group_id, owner_id, from_schedule into v_group_id, v_owner_id, v_from_schedule
      from public.capsules where id = new.capsule_id;

    -- Nobody is told about a scheduled capsule, or about joining one themselves.
    if v_group_id is not null and not v_from_schedule
       and new.user_id is distinct from (select auth.uid()) then
      -- pushed_at stamped here: the caller sends the Expo push in the same request.
      insert into public.notifications (user_id, capsule_id, actor_id, type, sent_at, pushed_at)
      values (new.user_id, new.capsule_id, v_owner_id, 'group_capsule', now(), now());
    end if;
  end if;
  return new;
end;
$function$;
revoke all on function public.notify_on_invite() from public, anon, authenticated;
