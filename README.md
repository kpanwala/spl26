# SPL26 Live Cricket Tournament Tracker (v3)

Zero SQL changes required — drop directly into your existing GitHub/Vercel repo.

## What's New in v3
- **Auto Match Number:** Automatically detects completed matches in Supabase and defaults to the next match number (e.g., if 2 matches are in DB, starts at Match #3).
- **Full 2-Innings Match Flow:** Choose **Batting First** and **Bowling First**; tap **End Innings 1 → Start Innings 2** to auto-swap teams (with **↩ Back to Innings 1** undo); tap **✔ Finish Match & Save Both Innings** when the match ends.
- **Last-Match-Played Rules Engine:** Cooldowns check each team/player's actual last played match(es) rather than global match numbers, enforcing 6 minimum bowlers and 1 Cat A + 1 Cat B 2-over bowlers.
- **Faster Admin Bowling:** Removed `+1 Ball` and `Undo Ball` — log each over in 1 tap with `↩ Undo Over`.
- **Daylight-Friendly Mobile Theme + Blocked Player Accordions:** Bright, high-contrast sports UI for outdoor mobile use, with expandable accordions on every blocked player explaining the exact match and reason.

## Deploy to Vercel
1. Replace the files in your GitHub repository with the contents of this folder and push.
2. Vercel automatically runs `npm run build` (`build-env.js`) using your existing `SUPABASE_URL` and `SUPABASE_ANON_KEY` environment variables.
