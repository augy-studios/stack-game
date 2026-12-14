// A browser's skill for online matches: its percentile (0..1, 1 = best) on
// the best-score board, worked out in the database from the games this
// client_key started (migrations/004_uwustack_match_skill.sql). null when the
// browser has no game on the board, or when the function is not applied yet,
// so matchmaking still works unrated.

import { rpc } from "./supabase.js";

export async function skillFor(clientKey) {
  try {
    const value = await rpc("uwustack_match_skill", { p_client_key: clientKey });
    const n = typeof value === "number" ? value : Number(value);
    return value === null || value === undefined || !Number.isFinite(n) ? null : Math.min(1, Math.max(0, n));
  } catch {
    return null;
  }
}
