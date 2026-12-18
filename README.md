# SPL26 Live Cricket Tournament Tracker (v4)

Zero SQL changes required — drop directly into your existing GitHub/Vercel repo.

## Fixed in v4
- **6, 7, or 8 Bowlers Supported:** Enforces minimum 6 distinct bowlers without blocking the 7th or 8th bowler. Still enforces max 2 overs per bowler and prevents two bowlers from the same category (A or B) from bowling 2 overs each.
- **0-Wicket Matches Count as Cooldown Served:** Cooldowns track matches played by the team (`teamPlayedMatchNumbers`), so even if openers finish an innings without losing a wicket, that match counts as 1 of 2 cooldown matches served (displayed clearly in blocked accordions and the Cooldowns matrix).
