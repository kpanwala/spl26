# SPL26 Live Cricket Tournament Tracker (Auto-Connected)

Pre-configured with your Supabase project via `.env` and `build-env.js`.

## 1. One-Time Database Setup
Open your Supabase SQL Editor and run `supabase-schema.sql` once to create the tables and enable Realtime on `live_state`.

## 2. Run Locally
- **Quickest:** Double-click `index.html` (`env.js` is already pre-generated).
- **Via Node:** Run `npm start` (regenerates `env.js` from `.env` and serves at `http://localhost:3000`).

## 3. Deploy Free on Vercel
1. Push this folder to GitHub (`.gitignore` excludes `.env` and `env.js`).
2. Import the repo on `vercel.com`.
3. In Vercel **Settings → Environment Variables**, add:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
4. Deploy — `vercel.json` automatically runs `npm run build` to generate `env.js`.

## Admin Login
- **Username:** `spl26`
- **Password:** `thankyou`
# spl26
