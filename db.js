/**
 * Bandwidth-Optimized Persistence & Live Sync Layer
 * - Auto-connects to Supabase using window.ENV (generated from .env / Vercel env vars).
 * - Uses Supabase Realtime on a single `live_state` row (~1 KB payload per ball/wicket/undo).
 */

const STORAGE_KEY = "spl26_cricket_data_v2";
const LIVE_KEY = "spl26_cricket_live_v2";
const SUPABASE_CFG_KEY = "spl26_supabase_cfg_v2";

function createDefaultData() {
  const teamNames = ["Team Alpha", "Team Bravo", "Team Charlie", "Team Delta"];
  const teams = [];
  const players = [];
  teamNames.forEach((tName, tIdx) => {
    const teamId = `team-${tIdx + 1}`;
    teams.push({ id: teamId, name: tName });
    for (let i = 1; i <= 8; i++) {
      players.push({
        id: `${teamId}-p${i}`,
        team_id: teamId,
        name: `${tName.split(" ")[1]} P${i}`,
        category: i <= 4 ? "A" : "B",
        is_captain: i === 1,
      });
    }
  });
  return { teams, players, matchRecords: [], dataVersion: 1 };
}

function createDefaultLiveState(teams) {
  return {
    matchNumber: 1,
    battingTeamId: teams[0]?.id || "team-1",
    bowlingTeamId: teams[1]?.id || "team-2",
    enforce34Pair: true,
    battingOrder: [],
    wickets: 0,
    bowlingOvers: [],
    currentOverBowlerId: null,
    ballsInCurrentOver: 0,
  };
}

window.TournamentDB = {
  supabaseClient: null,
  realtimeChannel: null,
  localChannel: typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("spl26_live_sync") : null,

  getSupabaseConfig() {
    if (window.ENV?.SUPABASE_URL && window.ENV?.SUPABASE_ANON_KEY) {
      return {
        url: window.ENV.SUPABASE_URL,
        key: window.ENV.SUPABASE_ANON_KEY,
      };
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

  loadLocalLive(teams) {
    try {
      const raw = localStorage.getItem(LIVE_KEY);
      if (raw) return JSON.parse(raw);
    } catch {}
    const def = createDefaultLiveState(teams);
    localStorage.setItem(LIVE_KEY, JSON.stringify(def));
    return def;
  },

  saveLocalLive(liveState) {
    localStorage.setItem(LIVE_KEY, JSON.stringify(liveState));
  },

  resetSample() {
    const data = createDefaultData();
    const live = createDefaultLiveState(data.teams);
    this.saveLocalData(data);
    this.saveLocalLive(live);
    return { data, live };
  },

  async broadcastLiveState(liveState, dataVersion) {
    this.saveLocalLive(liveState);
    if (this.localChannel) {
      this.localChannel.postMessage({ type: "LIVE_UPDATE", liveState, dataVersion });
    }
    if (!this.supabaseClient) return;
    const { error } = await this.supabaseClient
      .from("live_state")
      .upsert({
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

  async deleteMatchRecordCloud(matchId) {
    if (!this.supabaseClient) return;
    await this.supabaseClient.from("match_records").delete().eq("id", matchId);
  },

  async pullAllFromSupabase() {
    if (!this.supabaseClient) return null;
    const [tRes, pRes, mRes, lRes] = await Promise.all([
      this.supabaseClient.from("teams").select("id,name").order("id"),
      this.supabaseClient.from("players").select("id,team_id,name,category,is_captain").order("id"),
      this.supabaseClient.from("match_records").select("id,match_number,batting_team_id,bowling_team_id,batting_order,bowling_overs").order("match_number"),
      this.supabaseClient.from("live_state").select("payload,data_version").eq("id", "current").maybeSingle(),
    ]);
    if (tRes.error || pRes.error || mRes.error) {
      throw new Error((tRes.error || pRes.error || mRes.error).message);
    }
    const teams = tRes.data?.length ? tRes.data : null;
    if (!teams) return null;

    const data = {
      teams,
      players: pRes.data || [],
      matchRecords: mRes.data || [],
      dataVersion: lRes.data?.data_version || 1,
    };
    const live =
      lRes.data?.payload && lRes.data.payload.battingTeamId
        ? lRes.data.payload
        : createDefaultLiveState(teams);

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
