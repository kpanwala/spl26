/**
 * Bandwidth-Optimized Persistence & Live Sync Layer (Zero SQL Changes Needed)
 * - Auto-connects to Supabase via window.ENV (.env / Vercel Environment Variables).
 * - Syncs a single tiny `live_state` row (~1 KB) via Realtime WebSockets.
 */

const STORAGE_KEY = "spl26_cricket_data_v3";
const LIVE_KEY = "spl26_cricket_live_v3";
const SUPABASE_CFG_KEY = "spl26_supabase_cfg_v3";

function createDefaultData() {
  const teams = [
    { id: "team-1", name: "Royal Challengers" },
    { id: "team-2", name: "Mavericks 8" },
    { id: "team-3", name: "Devils" },
    { id: "team-4", name: "Mastermind" },
  ];
  const rosters = {
    "team-1": [
      ["Raj Jariwala (Raja)", "B", true], ["Kalp Panwala", "B", false], ["Jenith Dudhwala", "B", false], ["Hardik Patel", "B", false],
      ["Drashya Lineswala", "A", false], ["Sandeep Chapadiya", "A", false], ["Jignesh Gajiwala (Jiga)", "A", false], ["Soham Patel", "A", false],
    ],
    "team-2": [
      ["Harsh Gajiwala", "B", true], ["Smit Jariwala", "B", false], ["Parthik Mamrawala", "B", false], ["Vivek Modi", "B", false],
      ["Ketan Ghael", "A", false], ["Vrutik Dudhwala", "A", false], ["Hiren Soni", "A", false], ["Kamal Sakwala", "A", false],
    ],
    "team-3": [
      ["Raj Patel", "B", true], ["Utsav Dixit", "B", false], ["Fenil Jariwala", "B", false], ["Dhruv Jadawala (Babu)", "B", false],
      ["Rishi Dudhwala", "A", false], ["Sunil Vaghela", "A", false], ["Krunal Modi", "A", false], ["Sandeep Sakwala", "A", false],
    ],
    "team-4": [
      ["Abhishek Patadiya", "B", true], ["Ratnesh Modi", "B", false], ["Prit Mamrawala", "B", false], ["Dhvanil Limdiwala (Dhavu)", "B", false],
      ["Sunny Jariwala", "A", false], ["Jayesh Jariwala", "A", false], ["Rakesh Jariwala", "A", false], ["Bhavin Soni", "A", false],
    ],
  };
  const players = [];
  Object.entries(rosters).forEach(([teamId, list]) => {
    list.forEach(([name, category, is_captain], idx) => {
      players.push({ id: `${teamId}-p${idx + 1}`, team_id: teamId, name, category, is_captain });
    });
  });
  return { teams, players, matchRecords: [], dataVersion: 1 };
}

function createDefaultLiveState(teams, matchNumber = 1) {
  const t1 = teams[0]?.id || "team-1";
  const t2 = teams[1]?.id || "team-2";
  return {
    matchNumber,
    currentInnings: 1,
    team1Id: t1,
    team2Id: t2,
    battingTeamId: t1,
    bowlingTeamId: t2,
    enforce34Pair: true,
    battingOrder: [],
    wickets: 0,
    bowlingOvers: [],
    innings1Snapshot: null,
  };
}

function normalizeLiveState(raw, teams, nextMatchNumber) {
  const base = createDefaultLiveState(teams, nextMatchNumber);
  if (!raw || !raw.battingTeamId) return base;
  const merged = {
    ...base,
    ...raw,
    currentInnings: raw.currentInnings === 2 ? 2 : 1,
    team1Id: raw.team1Id || raw.battingTeamId || base.team1Id,
    team2Id: raw.team2Id || raw.bowlingTeamId || base.team2Id,
    battingOrder: Array.isArray(raw.battingOrder) ? raw.battingOrder : [],
    bowlingOvers: Array.isArray(raw.bowlingOvers) ? raw.bowlingOvers : [],
    wickets: Number(raw.wickets) || 0,
    innings1Snapshot: raw.innings1Snapshot || null,
  };
  // If match hasn't started yet and DB has newer matches, auto-advance matchNumber
  const isFresh =
    merged.currentInnings === 1 &&
    merged.battingOrder.length === 0 &&
    merged.bowlingOvers.length === 0 &&
    !merged.innings1Snapshot;
  if (isFresh && merged.matchNumber < nextMatchNumber) {
    merged.matchNumber = nextMatchNumber;
  }
  return merged;
}

window.TournamentDB = {
  supabaseClient: null,
  realtimeChannel: null,
  localChannel: typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("spl26_live_v3") : null,

  getSupabaseConfig() {
    if (window.ENV?.SUPABASE_URL && window.ENV?.SUPABASE_ANON_KEY) {
      return { url: window.ENV.SUPABASE_URL, key: window.ENV.SUPABASE_ANON_KEY };
    }
    try {
      return JSON.parse(localStorage.getItem(SUPABASE_CFG_KEY) || "{}");
    } catch {
      return {};
    }
  },

  initSupabase() {
    const { url, key } = this.getSupabaseConfig();
    if (url && key && window.supabase) {
      this.supabaseClient = window.supabase.createClient(url, key);
      return true;
    }
    this.supabaseClient = null;
    return false;
  },

  saveSupabaseConfig(url, key) {
    if (!url || !key) {
      localStorage.removeItem(SUPABASE_CFG_KEY);
      this.supabaseClient = null;
      return false;
    }
    localStorage.setItem(SUPABASE_CFG_KEY, JSON.stringify({ url: url.trim(), key: key.trim() }));
    return this.initSupabase();
  },

  loadLocalData() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch {}
    const def = createDefaultData();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(def));
    return def;
  },

  saveLocalData(data) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  },

  loadLocalLive(teams, nextMatchNumber = 1) {
    try {
      const raw = JSON.parse(localStorage.getItem(LIVE_KEY) || "null");
      return normalizeLiveState(raw, teams, nextMatchNumber);
    } catch {
      return createDefaultLiveState(teams, nextMatchNumber);
    }
  },

  saveLocalLive(liveState) {
    localStorage.setItem(LIVE_KEY, JSON.stringify(liveState));
  },

  createFreshLiveState(teams, matchNumber) {
    return createDefaultLiveState(teams, matchNumber);
  },

  async broadcastLiveState(liveState, dataVersion) {
    this.saveLocalLive(liveState);
    if (this.localChannel) {
      this.localChannel.postMessage({ type: "LIVE_UPDATE", liveState, dataVersion });
    }
    if (!this.supabaseClient) return;
    const { error } = await this.supabaseClient.from("live_state").upsert({
      id: "current",
      payload: liveState,
      data_version: dataVersion,
      updated_at: new Date().toISOString(),
    });
    if (error) console.error("Live push error:", error.message);
  },

  async pushStaticData(data) {
    data.dataVersion = Date.now();
    this.saveLocalData(data);
    if (this.localChannel) {
      this.localChannel.postMessage({ type: "DATA_UPDATE", data });
    }
    if (!this.supabaseClient) return;

    if (data.teams.length) {
      const { error } = await this.supabaseClient.from("teams").upsert(data.teams);
      if (error) throw error;
    }
    if (data.players.length) {
      const { error } = await this.supabaseClient.from("players").upsert(data.players);
      if (error) throw error;
    }
    if (data.matchRecords.length) {
      const { error } = await this.supabaseClient.from("match_records").upsert(data.matchRecords);
      if (error) throw error;
    }
  },

  async deleteMatchRecordsByNumberCloud(matchNumber) {
    if (!this.supabaseClient) return;
    await this.supabaseClient.from("match_records").delete().eq("match_number", matchNumber);
  },

  async deleteSingleMatchRecordCloud(id) {
    if (!this.supabaseClient) return;
    await this.supabaseClient.from("match_records").delete().eq("id", id);
  },

  async pullAllFromSupabase() {
    if (!this.supabaseClient) return null;
    const [tRes, pRes, mRes, lRes] = await Promise.all([
      this.supabaseClient.from("teams").select("id,name").order("id"),
      this.supabaseClient.from("players").select("id,team_id,name,category,is_captain").order("id"),
      this.supabaseClient
        .from("match_records")
        .select("id,match_number,batting_team_id,bowling_team_id,batting_order,bowling_overs")
        .order("match_number"),
      this.supabaseClient.from("live_state").select("payload,data_version").eq("id", "current").maybeSingle(),
    ]);
    if (tRes.error || pRes.error || mRes.error) {
      throw new Error((tRes.error || pRes.error || mRes.error).message);
    }
    const teams = tRes.data?.length ? tRes.data : null;
    if (!teams) return null;

    const matchRecords = mRes.data || [];
    const nextMatchNum = window.TournamentRulesEngine.getNextMatchNumber(matchRecords);

    const data = {
      teams,
      players: pRes.data || [],
      matchRecords,
      dataVersion: lRes.data?.data_version || 1,
    };
    const live = normalizeLiveState(lRes.data?.payload, teams, nextMatchNum);

    this.saveLocalData(data);
    this.saveLocalLive(live);
    return { data, live };
  },

  subscribeLive(onLiveUpdate, onStaticRefreshNeeded) {
    if (this.localChannel) {
      this.localChannel.onmessage = (ev) => {
        if (ev.data?.type === "LIVE_UPDATE") onLiveUpdate(ev.data.liveState, ev.data.dataVersion);
        if (ev.data?.type === "DATA_UPDATE") onStaticRefreshNeeded(ev.data.data);
      };
    }

    if (this.realtimeChannel && this.supabaseClient) {
      this.supabaseClient.removeChannel(this.realtimeChannel);
    }
    if (!this.supabaseClient) return;

    this.realtimeChannel = this.supabaseClient
      .channel("spl26-live-row")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "live_state", filter: "id=eq.current" },
        (payload) => {
          const row = payload.new;
          if (row?.payload && row.payload.battingTeamId) {
            onLiveUpdate(row.payload, row.data_version);
          }
        }
      )
      .subscribe();
  },
};
