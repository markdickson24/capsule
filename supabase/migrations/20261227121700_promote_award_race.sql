-- Two upvotes landing together each counted without the other, so a suggestion
-- could reach half the members and stay pending. The row lock makes the second
-- one wait, and then count both.
create or replace function public._promote_superlative()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_capsule_id uuid;
  v_status     text;
  v_upvotes    integer;
  v_members    integer;
begin
  select capsule_id, status
    into v_capsule_id, v_status
    from public.superlative_categories
   where id = NEW.category_id
     for no key update;

  if v_status is distinct from 'pending' then
    return null;
  end if;

  select count(*) into v_upvotes
    from public.superlative_upvotes
   where category_id = NEW.category_id;

  select count(*) into v_members
    from public.capsule_members
   where capsule_id = v_capsule_id
     and joined_at is not null;

  if v_members > 0
     and v_upvotes >= ceil(v_members::numeric / 2) then
    update public.superlative_categories
       set status = 'live', promoted_at = now()
     where id = NEW.category_id
       and status = 'pending';
  end if;

  return null;
end;
$$;
