-- People search runs display_name ilike '%q%' over every user with no index.
-- A trigram index serves it.

create extension if not exists pg_trgm with schema extensions;

create index if not exists idx_users_display_name_trgm
  on public.users using gin (display_name extensions.gin_trgm_ops);

-- Rollback:
-- drop index public.idx_users_display_name_trgm; (the extension can stay)
