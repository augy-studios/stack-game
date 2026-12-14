-- uwuStack: the skill behind "Find a match". Paste into the Supabase SQL
-- editor and run once, after 001 and 003. Safe to run again.
--
-- A browser's skill is its percentile (0..1, 1 = best) on the best-score
-- board: this browser's top leaderboard score, against every name's best
-- score. Games are tied to a browser by uwustack_games.client_key, which the
-- API checks on every submission. A browser with no game on the board has no
-- skill (null), and matchmaking treats it as 0.5.
--
-- Ties count half, so a lone player is 0.5, not 1.
create or replace function uwustack_match_skill(p_client_key text)
returns real
language sql
stable
as $$
  with mine as (
    select max(l.score) as score
    from uwustack_leaderboard l
    join uwustack_games g on g.id = l.game_id
    where g.client_key = p_client_key
  )
  select case
    when (select score from mine) is null then null
    else (
      select ((count(*) filter (where b.score < m.score))
            + 0.5 * (count(*) filter (where b.score = m.score)))::real
            / nullif(count(*), 0)
      from uwustack_leaderboard_best b, mine m
    )
  end;
$$;

revoke all on function uwustack_match_skill(text) from public, anon, authenticated;
grant execute on function uwustack_match_skill(text) to service_role;
