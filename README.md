# SPL26 Live Cricket Tournament Tracker (v6)

Updated for **Double Round-Robin (4 teams × 2 = 12 league matches)** + Knockouts (**Semi-Final 1 (13)**, **Semi-Final 2 (14)**, **Final (15)**).

## What's Fixed in v6
- **Match Dropdowns (`index.html`):** Both Admin Match Setup and Cooldown Matrix now list **Match 1 to Match 12**, followed by **Semi-Final 1 (13)**, **Semi-Final 2 (14)**, and **Final (15)**.
- **Match Labels & Auto-Advance (`app.js`, `rules-engine.js`):** Updated `formatMatchLabel()` and auto-next-match caps from 12 to 15.

## Important One-Time SQL Update for Knockouts (Matches 13–15)
Your existing Supabase table had `CHECK (match_number BETWEEN 1 AND 12)`. Run this safe 2-line SQL in Supabase SQL Editor before saving Semi-Finals/Final (preserves all existing data):

```sql
ALTER TABLE match_records DROP CONSTRAINT IF EXISTS match_records_match_number_check;
ALTER TABLE match_records ADD CONSTRAINT match_records_match_number_check CHECK (match_number BETWEEN 1 AND 20);
```
