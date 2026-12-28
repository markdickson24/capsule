-- Changing your reaction updates reactions.emoji, but no UPDATE policy existed,
-- so the change silently saved nothing. People may now update their own
-- reaction, and only its emoji.

create policy "Users can change their own reaction" on public.reactions
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

revoke update on public.reactions from anon, authenticated;
grant update (emoji) on public.reactions to authenticated;

-- Rollback:
-- drop policy "Users can change their own reaction" on public.reactions;
-- revoke update (emoji) on public.reactions from authenticated;
-- grant update on public.reactions to anon, authenticated;
