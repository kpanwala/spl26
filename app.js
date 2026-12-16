const ADMIN_USER = "spl26";
const ADMIN_PASS = "thankyou";
const ADMIN_SESSION_KEY = "spl26_admin_logged_in";

let appData = window.TournamentDB.loadLocalData();
let liveState = window.TournamentDB.loadLocalLive(appData.teams);
let isSupabaseConnected = window.TournamentDB.initSupabase();
let isAdmin = sessionStorage.getItem(ADMIN_SESSION_KEY) === "1";
let viewerPanel = "batting";
let adminTab = "live";

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => el.classList.remove("show"), 2200);
}

function updateHeaderUI() {
  const dot = document.getElementById("liveStatusDot");
  if (isSupabaseConnected) {
    dot.textContent = "LIVE · Cloud";
    dot.classList.remove("local");
  } else {
    dot.textContent = "LIVE · Local";
    dot.classList.add("local");
  }

  document.getElementById("openLoginBtn").classList.toggle("hidden", isAdmin);
  document.getElementById("adminLogoutBtn").classList.toggle("hidden", !isAdmin);
  document.getElementById("viewerScreen").classList.toggle("hidden", isAdmin);
  document.getElementById("adminScreen").classList.toggle("hidden", !isAdmin);
}

async function syncLiveChange() {
  renderAll();
  await window.TournamentDB.broadcastLiveState(liveState, appData.dataVersion || 1);
}

async function syncStaticAndLive() {
  try {
    await window.TournamentDB.pushStaticData(appData);
    await window.TournamentDB.broadcastLiveState(liveState, appData.dataVersion);
  } catch (err) {
    showToast("Saved locally (cloud sync error)");
    console.error(err);
  }
  renderAll();
}

/* ==================== ADMIN LOGIN / LOGOUT ==================== */
const loginModal = document.getElementById("loginModal");

document.getElementById("openLoginBtn").addEventListener("click", () => {
  document.getElementById("loginError").textContent = "";
  document.getElementById("loginUser").value = "";
  document.getElementById("loginPass").value = "";
  loginModal.classList.add("open");
  document.getElementById("loginUser").focus();
});

document.getElementById("closeLoginBtn").addEventListener("click", () => {
  loginModal.classList.remove("open");
});

document.getElementById("loginForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const u = document.getElementById("loginUser").value.trim();
  const p = document.getElementById("loginPass").value;
  if (u === ADMIN_USER && p === ADMIN_PASS) {
    isAdmin = true;
    sessionStorage.setItem(ADMIN_SESSION_KEY, "1");
    loginModal.classList.remove("open");
    renderAll();
    showToast("Admin mode enabled");
  } else {
    document.getElementById("loginError").textContent = "Invalid username or password.";
  }
});

document.getElementById("adminLogoutBtn").addEventListener("click", () => {
  isAdmin = false;
  sessionStorage.removeItem(ADMIN_SESSION_KEY);
  renderAll();
  showToast("Switched to Viewer mode");
});

/* ==================== VIEWER SCREEN (DEFAULT, MOBILE-FIRST) ==================== */
document.querySelectorAll("[data-viewer-panel]").forEach((btn) => {
  btn.addEventListener("click", () => {
    viewerPanel = btn.dataset.viewerPanel;
    document.querySelectorAll("[data-viewer-panel]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    renderViewerScreen();
  });
});

function renderViewerScreen() {
  const batTeam = appData.teams.find((t) => t.id === liveState.battingTeamId);
  const bowlTeam = appData.teams.find((t) => t.id === liveState.bowlingTeamId);

  document.getElementById("vMatchLabel").textContent =
    liveState.matchNumber <= 6 ? `Match #${liveState.matchNumber}` : liveState.matchNumber === 7 ? "Semi-Final" : "Final";
  document.getElementById("vMatchTeams").textContent = `${batTeam?.name || "Batting"} vs ${bowlTeam?.name || "Bowling"}`;

  document.getElementById("vStatOvers").textContent = `${liveState.bowlingOvers.length}.${liveState.ballsInCurrentOver}/8`;
  document.getElementById("vStatWickets").textContent = `${liveState.wickets}/7`;
  document.getElementById("vStatBatters").textContent = `${liveState.battingOrder.length}/8`;
  const distinctBowlers = new Set(liveState.bowlingOvers.map((o) => o.playerId));
  if (liveState.currentOverBowlerId) distinctBowlers.add(liveState.currentOverBowlerId);
  document.getElementById("vStatBowlers").textContent = `${distinctBowlers.size}/6`;

  document.getElementById("viewerBattingCard").classList.toggle("hidden", viewerPanel !== "batting");
  document.getElementById("viewerBowlingCard").classList.toggle("hidden", viewerPanel !== "bowling");

  const batRoster = appData.players.filter((p) => p.team_id === liveState.battingTeamId);
  const batEval = window.TournamentRulesEngine.evaluateNextBatters({
    roster: batRoster,
    teamId: liveState.battingTeamId,
    currentMatchNumber: liveState.matchNumber,
    matchRecords: appData.matchRecords,
    currentBattingOrder: liveState.battingOrder,
    enforce34Pair: liveState.enforce34Pair,
  });

  document.getElementById("vBatTeamName").textContent = batTeam?.name || "";
  document.getElementById("vBattingRule").textContent = batEval.ruleNote;
  document.getElementById("vBattingOrder").innerHTML = liveState.battingOrder.length
    ? liveState.battingOrder
        .map((b) => {
          const p = batRoster.find((pl) => pl.id === b.playerId);
          return `<span class="pill">#${b.position} ${p?.name || "?"} (${p?.category})</span>`;
        })
        .join("")
    : `<span class="muted">Waiting for openers...</span>`;

  document.getElementById("vEligibleBatters").innerHTML = batEval.players
    .map(
      ({ player, eligible, reason }) => `
      <li class="player-item ${eligible ? "eligible" : "blocked"}">
        <div>
          <div class="player-name">
            ${player.name}
            <span class="badge ${player.category === "A" ? "badge-a" : "badge-b"}">Cat ${player.category}</span>
            ${player.is_captain ? '<span class="badge badge-cap">C</span>' : ""}
          </div>
          <div class="player-reason">${reason}</div>
        </div>
        <span class="badge ${eligible ? "badge-ok" : "badge-block"}">${eligible ? "Can Bat" : "Blocked"}</span>
      </li>
    `
    )
    .join("");

  const bowlRoster = appData.players.filter((p) => p.team_id === liveState.bowlingTeamId);
  const bowlEval = window.TournamentRulesEngine.evaluateNextBowlers({
    roster: bowlRoster,
    teamId: liveState.bowlingTeamId,
    currentMatchNumber: liveState.matchNumber,
    matchRecords: appData.matchRecords,
    currentBowlingOvers: liveState.bowlingOvers,
  });

  const activeBowler = bowlRoster.find((p) => p.id === liveState.currentOverBowlerId);
  document.getElementById("vBowlTeamName").textContent = bowlTeam?.name || "";
  document.getElementById("vBowlingRule").textContent = activeBowler
    ? `Bowling Now (Over ${liveState.bowlingOvers.length + 1}, Ball ${liveState.ballsInCurrentOver}/6): ${activeBowler.name} (Cat ${activeBowler.category})`
    : bowlEval.ruleNote;

  document.getElementById("vCompletedOvers").innerHTML = liveState.bowlingOvers.length
    ? liveState.bowlingOvers
        .map((o) => {
          const p = bowlRoster.find((pl) => pl.id === o.playerId);
          return `<span class="pill">Ov ${o.overNumber}: ${p?.name || "?"}</span>`;
        })
        .join("")
    : `<span class="muted">No overs completed yet.</span>`;

  document.getElementById("vEligibleBowlers").innerHTML = bowlEval.players
    .map(({ player, eligible, reason }) => {
      const isCurrent = player.id === liveState.currentOverBowlerId;
      return `
        <li class="player-item ${isCurrent ? "active-bowler" : eligible ? "eligible" : "blocked"}">
          <div>
            <div class="player-name">
              ${player.name}
              <span class="badge ${player.category === "A" ? "badge-a" : "badge-b"}">Cat ${player.category}</span>
              ${player.is_captain ? '<span class="badge badge-cap">C</span>' : ""}
            </div>
            <div class="player-reason">${isCurrent ? "Currently bowling this over" : reason}</div>
          </div>
          <span class="badge ${isCurrent ? "badge-cap" : eligible ? "badge-ok" : "badge-block"}">
            ${isCurrent ? "Bowling" : eligible ? "Can Bowl" : "Blocked"}
          </span>
        </li>
      `;
    })
    .join("");
}

/* ==================== ADMIN NAVIGATION ==================== */
document.querySelectorAll("[data-admin-tab]").forEach((btn) => {
  btn.addEventListener("click", () => {
    adminTab = btn.dataset.adminTab;
    document.querySelectorAll("[data-admin-tab]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    document.querySelectorAll(".admin-panel").forEach((p) => p.classList.add("hidden"));
    document.getElementById(`admin-${adminTab}`).classList.remove("hidden");
    renderAll();
  });
});

/* ==================== ADMIN: LIVE CONTROLS + UNDO/RETRACT ==================== */
function renderAdminSelectors() {
  const opts = appData.teams.map((t) => `<option value="${t.id}">${t.name}</option>`).join("");
  const batSel = document.getElementById("aBatTeam");
  const bowlSel = document.getElementById("aBowlTeam");
  const cdSel = document.getElementById("cooldownTeamSelect");

  batSel.innerHTML = opts;
  bowlSel.innerHTML = opts;
  cdSel.innerHTML = opts;

  document.getElementById("aMatchNum").value = String(liveState.matchNumber);
  batSel.value = liveState.battingTeamId;
  bowlSel.value = liveState.bowlingTeamId;
  document.getElementById("aEnforce34").checked = !!liveState.enforce34Pair;
}

document.getElementById("aMatchNum").addEventListener("change", (e) => {
  liveState.matchNumber = Number(e.target.value);
  syncLiveChange();
});

document.getElementById("aBatTeam").addEventListener("change", (e) => {
  liveState.battingTeamId = e.target.value;
  liveState.battingOrder = [];
  liveState.wickets = 0;
  syncLiveChange();
});

document.getElementById("aBowlTeam").addEventListener("change", (e) => {
  liveState.bowlingTeamId = e.target.value;
  liveState.bowlingOvers = [];
  liveState.currentOverBowlerId = null;
  liveState.ballsInCurrentOver = 0;
  syncLiveChange();
});

document.getElementById("aEnforce34").addEventListener("change", (e) => {
  liveState.enforce34Pair = e.target.checked;
  syncLiveChange();
});

document.getElementById("aAddWicketBtn").addEventListener("click", () => {
  if (liveState.battingOrder.length < 2) return showToast("Pick both openers first");
  if (liveState.wickets >= 7) return showToast("All out (7 wickets)");
  liveState.wickets += 1;
  syncLiveChange();
  showToast(`Wicket #${liveState.wickets} recorded`);
});

document.getElementById("aUndoWicketBtn").addEventListener("click", () => {
  if (liveState.wickets <= 0) return showToast("No wickets to undo");
  liveState.wickets -= 1;
  syncLiveChange();
  showToast("Last wicket retracted");
});

document.getElementById("aUndoBatterBtn").addEventListener("click", () => {
  if (!liveState.battingOrder.length) return showToast("No batter to retract");
  liveState.battingOrder.pop();
  syncLiveChange();
  showToast("Last batter retracted");
});

document.getElementById("aAddBallBtn").addEventListener("click", () => {
  if (liveState.bowlingOvers.length >= 8) return showToast("8 overs complete");
  if (!liveState.currentOverBowlerId) return showToast("Select a bowler first");
  liveState.ballsInCurrentOver += 1;
  if (liveState.ballsInCurrentOver >= 6) {
    liveState.bowlingOvers.push({
      overNumber: liveState.bowlingOvers.length + 1,
      playerId: liveState.currentOverBowlerId,
    });
    liveState.currentOverBowlerId = null;
    liveState.ballsInCurrentOver = 0;
    showToast(`Over ${liveState.bowlingOvers.length} completed`);
  }
  syncLiveChange();
});

document.getElementById("aCompleteOverBtn").addEventListener("click", () => {
  if (liveState.bowlingOvers.length >= 8) return showToast("8 overs complete");
  if (!liveState.currentOverBowlerId) return showToast("Select a bowler first");
  liveState.bowlingOvers.push({
    overNumber: liveState.bowlingOvers.length + 1,
    playerId: liveState.currentOverBowlerId,
  });
  liveState.currentOverBowlerId = null;
  liveState.ballsInCurrentOver = 0;
  syncLiveChange();
  showToast(`Over ${liveState.bowlingOvers.length} logged`);
});

document.getElementById("aUndoBallBtn").addEventListener("click", () => {
  if (liveState.ballsInCurrentOver > 0) {
    liveState.ballsInCurrentOver -= 1;
    syncLiveChange();
    showToast("1 ball retracted");
  } else if (liveState.bowlingOvers.length > 0 && !liveState.currentOverBowlerId) {
    const lastOver = liveState.bowlingOvers.pop();
    liveState.currentOverBowlerId = lastOver.playerId;
    liveState.ballsInCurrentOver = 5;
    syncLiveChange();
    showToast(`Reopened Over ${lastOver.overNumber} at 5 balls`);
  } else {
    showToast("No ball to retract");
  }
});

document.getElementById("aUndoOverBtn").addEventListener("click", () => {
  if (liveState.currentOverBowlerId) {
    liveState.currentOverBowlerId = null;
    liveState.ballsInCurrentOver = 0;
    syncLiveChange();
    showToast("Active bowler cleared");
  } else if (liveState.bowlingOvers.length > 0) {
    const removed = liveState.bowlingOvers.pop();
    syncLiveChange();
    showToast(`Over ${removed.overNumber} retracted`);
  } else {
    showToast("No over to retract");
  }
});

document.getElementById("aClearInningsBtn").addEventListener("click", () => {
  if (!confirm("Clear current live innings?")) return;
  liveState.battingOrder = [];
  liveState.wickets = 0;
  liveState.bowlingOvers = [];
  liveState.currentOverBowlerId = null;
  liveState.ballsInCurrentOver = 0;
  syncLiveChange();
  showToast("Live innings cleared");
});

document.getElementById("aSaveMatchBtn").addEventListener("click", async () => {
  if (liveState.battingTeamId === liveState.bowlingTeamId) {
    return showToast("Batting & Bowling teams must differ");
  }
  if (!liveState.battingOrder.length && !liveState.bowlingOvers.length) {
    return showToast("Log batting or bowling data first");
  }
  appData.matchRecords.push({
    id: `m${liveState.matchNumber}-${liveState.battingTeamId}-${Date.now()}`,
    match_number: liveState.matchNumber,
    batting_team_id: liveState.battingTeamId,
    bowling_team_id: liveState.bowlingTeamId,
    batting_order: [...liveState.battingOrder],
    bowling_overs: [...liveState.bowlingOvers],
    created_at: new Date().toISOString(),
  });
  liveState.battingOrder = [];
  liveState.wickets = 0;
  liveState.bowlingOvers = [];
  liveState.currentOverBowlerId = null;
  liveState.ballsInCurrentOver = 0;
  await syncStaticAndLive();
  showToast("Match saved to history!");
});

function renderAdminLive() {
  document.getElementById("aStatOvers").textContent = `${liveState.bowlingOvers.length}.${liveState.ballsInCurrentOver}/8`;
  document.getElementById("aStatWickets").textContent = `${liveState.wickets}/7`;
  document.getElementById("aStatBatters").textContent = `${liveState.battingOrder.length}/8`;
  const distinctBowlers = new Set(liveState.bowlingOvers.map((o) => o.playerId));
  if (liveState.currentOverBowlerId) distinctBowlers.add(liveState.currentOverBowlerId);
  document.getElementById("aStatBowlers").textContent = `${distinctBowlers.size}/6`;

  const batRoster = appData.players.filter((p) => p.team_id === liveState.battingTeamId);
  const batEval = window.TournamentRulesEngine.evaluateNextBatters({
    roster: batRoster,
    teamId: liveState.battingTeamId,
    currentMatchNumber: liveState.matchNumber,
    matchRecords: appData.matchRecords,
    currentBattingOrder: liveState.battingOrder,
    enforce34Pair: liveState.enforce34Pair,
  });

  document.getElementById("aBattingRule").textContent = batEval.ruleNote;
  document.getElementById("aBattingOrder").innerHTML = liveState.battingOrder.length
    ? liveState.battingOrder
        .map((b) => {
          const p = batRoster.find((pl) => pl.id === b.playerId);
          return `<span class="pill">#${b.position} ${p?.name || "?"}</span>`;
        })
        .join("")
    : `<span class="muted">No batters sent in yet.</span>`;

  const batUl = document.getElementById("aEligibleBatters");
  batUl.innerHTML = "";
  batEval.players.forEach(({ player, eligible, reason }) => {
    const li = document.createElement("li");
    li.className = `player-item ${eligible ? "eligible" : "blocked"}`;
    li.innerHTML = `
      <div>
        <div class="player-name">
          ${player.name}
          <span class="badge ${player.category === "A" ? "badge-a" : "badge-b"}">Cat ${player.category}</span>
        </div>
        <div class="player-reason">${reason}</div>
      </div>
      <button class="btn btn-sm" ${eligible ? "" : "disabled"}>Send #${batEval.nextPos}</button>
    `;
    if (eligible) {
      li.querySelector("button").addEventListener("click", () => {
        liveState.battingOrder.push({ position: batEval.nextPos, playerId: player.id });
        syncLiveChange();
      });
    }
    batUl.appendChild(li);
  });

  const bowlRoster = appData.players.filter((p) => p.team_id === liveState.bowlingTeamId);
  const bowlEval = window.TournamentRulesEngine.evaluateNextBowlers({
    roster: bowlRoster,
    teamId: liveState.bowlingTeamId,
    currentMatchNumber: liveState.matchNumber,
    matchRecords: appData.matchRecords,
    currentBowlingOvers: liveState.bowlingOvers,
  });

  const activeBowler = bowlRoster.find((p) => p.id === liveState.currentOverBowlerId);
  document.getElementById("aBowlingRule").textContent = activeBowler
    ? `Active: ${activeBowler.name} (Over ${liveState.bowlingOvers.length + 1}, Ball ${liveState.ballsInCurrentOver}/6)`
    : bowlEval.ruleNote;

  document.getElementById("aCompletedOvers").innerHTML = liveState.bowlingOvers.length
    ? liveState.bowlingOvers
        .map((o) => {
          const p = bowlRoster.find((pl) => pl.id === o.playerId);
          return `<span class="pill">Ov ${o.overNumber}: ${p?.name || "?"}</span>`;
        })
        .join("")
    : `<span class="muted">No overs completed yet.</span>`;

  const bowlUl = document.getElementById("aEligibleBowlers");
  bowlUl.innerHTML = "";
  bowlEval.players.forEach(({ player, eligible, reason }) => {
    const isCurrent = player.id === liveState.currentOverBowlerId;
    const li = document.createElement("li");
    li.className = `player-item ${isCurrent ? "active-bowler" : eligible ? "eligible" : "blocked"}`;
    li.innerHTML = `
      <div>
        <div class="player-name">
          ${player.name}
          <span class="badge ${player.category === "A" ? "badge-a" : "badge-b"}">Cat ${player.category}</span>
        </div>
        <div class="player-reason">${isCurrent ? "Currently bowling" : reason}</div>
      </div>
      <button class="btn btn-sm ${isCurrent ? "btn-warn" : ""}" ${!eligible || liveState.currentOverBowlerId ? "disabled" : ""}>
        ${isCurrent ? "Bowling" : `Ov #${bowlEval.nextOver}`}
      </button>
    `;
    if (eligible && !liveState.currentOverBowlerId) {
      li.querySelector("button").addEventListener("click", () => {
        liveState.currentOverBowlerId = player.id;
        liveState.ballsInCurrentOver = 0;
        syncLiveChange();
      });
    }
    bowlUl.appendChild(li);
  });
}

/* ==================== ADMIN: TEAMS & PLAYERS ==================== */
function renderAdminTeams() {
  const container = document.getElementById("aTeamsContainer");
  container.innerHTML = "";
  appData.teams.forEach((team) => {
    const roster = appData.players.filter((p) => p.team_id === team.id);
    const card = document.createElement("div");
    card.className = "card";
    card.innerHTML = `
      <div class="space-between" style="margin-bottom:0.65rem;">
        <input type="text" value="${team.name}" data-team-id="${team.id}" style="font-weight:700; flex:1;" />
        <span class="muted">A:${roster.filter((p) => p.category === "A").length} B:${roster.filter((p) => p.category === "B").length}</span>
      </div>
      <ul class="player-list">
        ${roster
          .map(
            (p) => `
          <li class="player-item">
            <input type="text" value="${p.name}" data-player-id="${p.id}" style="flex:1; min-width:100px;" />
            <div class="row" style="gap:0.3rem;">
              <button class="btn btn-sm ${p.category === "A" ? "" : "btn-secondary"}" data-cat-id="${p.id}">Cat ${p.category}</button>
              <button class="btn btn-sm ${p.is_captain ? "btn-warn" : "btn-secondary"}" data-cap-id="${p.id}">${p.is_captain ? "C" : "Cap"}</button>
            </div>
          </li>
        `
          )
          .join("")}
      </ul>
    `;
    container.appendChild(card);
  });

  container.querySelectorAll("[data-team-id]").forEach((inp) => {
    inp.addEventListener("change", (e) => {
      const t = appData.teams.find((x) => x.id === e.target.dataset.teamId);
      if (t) {
        t.name = e.target.value.trim() || t.name;
        syncStaticAndLive();
        showToast("Team saved");
      }
    });
  });

  container.querySelectorAll("[data-player-id]").forEach((inp) => {
    inp.addEventListener("change", (e) => {
      const p = appData.players.find((x) => x.id === e.target.dataset.playerId);
      if (p) {
        p.name = e.target.value.trim() || p.name;
        syncStaticAndLive();
        showToast("Player saved");
      }
    });
  });

  container.querySelectorAll("[data-cat-id]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      const p = appData.players.find((x) => x.id === e.target.dataset.catId);
      if (p) {
        p.category = p.category === "A" ? "B" : "A";
        syncStaticAndLive();
      }
    });
  });

  container.querySelectorAll("[data-cap-id]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      const p = appData.players.find((x) => x.id === e.target.dataset.capId);
      if (p) {
        appData.players.filter((x) => x.team_id === p.team_id).forEach((x) => (x.is_captain = x.id === p.id));
        syncStaticAndLive();
      }
    });
  });
}

document.getElementById("aResetSampleBtn").addEventListener("click", async () => {
  if (!confirm("Reset all teams, players, and match history?")) return;
  const res = window.TournamentDB.resetSample();
  appData = res.data;
  liveState = res.live;
  await syncStaticAndLive();
  showToast("Reset to sample data");
});

/* ==================== ADMIN: HISTORY & COOLDOWNS ==================== */
function renderAdminHistory() {
  const teamId = document.getElementById("cooldownTeamSelect").value || appData.teams[0]?.id;
  const matchNum = Number(document.getElementById("cooldownMatchSelect").value || 2);
  const roster = appData.players.filter((p) => p.team_id === teamId);

  const opBlocked = window.TournamentRulesEngine.getOpenerCooldownIds(teamId, matchNum, appData.matchRecords);
  const ovBlocked = window.TournamentRulesEngine.getTwoOverCooldownIds(teamId, matchNum, appData.matchRecords);

  document.getElementById("cooldownTableBody").innerHTML = roster
    .map(
      (p) => `
    <tr>
      <td><strong>${p.name}</strong></td>
      <td><span class="badge ${p.category === "A" ? "badge-a" : "badge-b"}">${p.category}</span></td>
      <td>${opBlocked.has(p.id) ? '<span class="badge badge-block">#5–#8 Only</span>' : '<span class="badge badge-ok">Top-4 OK</span>'}</td>
      <td>${ovBlocked.has(p.id) ? '<span class="badge badge-block">Max 1 Ov</span>' : '<span class="badge badge-ok">2 Ov OK</span>'}</td>
    </tr>
  `
    )
    .join("");

  const histEl = document.getElementById("aMatchHistoryList");
  if (!appData.matchRecords.length) {
    histEl.innerHTML = `<p class="muted">No saved matches yet.</p>`;
    return;
  }

  histEl.innerHTML = appData.matchRecords
    .slice()
    .reverse()
    .map((m) => {
      const batT = appData.teams.find((t) => t.id === m.batting_team_id)?.name || m.batting_team_id;
      const bowlT = appData.teams.find((t) => t.id === m.bowling_team_id)?.name || m.bowling_team_id;
      return `
        <div class="card" style="background:var(--bg); margin-bottom:0.6rem;">
          <div class="space-between">
            <strong>Match #${m.match_number}: ${batT} vs ${bowlT}</strong>
            <button class="btn btn-sm btn-danger" data-del-match="${m.id}">Delete</button>
          </div>
          <div class="pill-list">
            ${(m.batting_order || []).map((b) => `<span class="pill">#${b.position} ${appData.players.find((p) => p.id === b.playerId)?.name || "?"}</span>`).join("")}
          </div>
          <div class="pill-list">
            ${(m.bowling_overs || []).map((o) => `<span class="pill">Ov ${o.overNumber}: ${appData.players.find((p) => p.id === o.playerId)?.name || "?"}</span>`).join("")}
          </div>
        </div>
      `;
    })
    .join("");

  histEl.querySelectorAll("[data-del-match]").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      const id = e.target.dataset.delMatch;
      appData.matchRecords = appData.matchRecords.filter((m) => m.id !== id);
      await window.TournamentDB.deleteMatchRecordCloud(id);
      await syncStaticAndLive();
      showToast("Match deleted");
    });
  });
}

document.getElementById("cooldownTeamSelect").addEventListener("change", renderAdminHistory);
document.getElementById("cooldownMatchSelect").addEventListener("change", renderAdminHistory);

/* ==================== ADMIN: SUPABASE SETTINGS ==================== */
function renderAdminDb() {
  const cfg = window.TournamentDB.getSupabaseConfig();
  document.getElementById("sbUrl").value = cfg.url || "";
  document.getElementById("sbKey").value = cfg.key || "";
}

document.getElementById("sbSaveBtn").addEventListener("click", async () => {
  const url = document.getElementById("sbUrl").value;
  const key = document.getElementById("sbKey").value;
  isSupabaseConnected = window.TournamentDB.saveSupabaseConfig(url, key);
  setupRealtimeSubscription();
  if (isSupabaseConnected) {
    await syncStaticAndLive();
    showToast("Supabase connected & synced!");
  } else {
    renderAll();
    showToast("Switched to Local mode");
  }
});

document.getElementById("sbPullBtn").addEventListener("click", async () => {
  try {
    const pulled = await window.TournamentDB.pullAllFromSupabase();
    if (pulled) {
      appData = pulled.data;
      liveState = pulled.live;
      renderAll();
      showToast("Pulled latest cloud data!");
    } else {
      showToast("Cloud tables empty — push local data first");
    }
  } catch (err) {
    alert("Pull failed: " + err.message);
  }
});

/* ==================== REALTIME SUBSCRIPTION ==================== */
function setupRealtimeSubscription() {
  window.TournamentDB.subscribeLive(
    async (incomingLive, incomingVersion) => {
      liveState = incomingLive;
      if (incomingVersion && incomingVersion !== appData.dataVersion && isSupabaseConnected) {
        const pulled = await window.TournamentDB.pullAllFromSupabase();
        if (pulled) {
          appData = pulled.data;
          liveState = pulled.live;
        }
      }
      renderAll();
    },
    (incomingData) => {
      appData = incomingData;
      renderAll();
    }
  );
}

/* ==================== INIT ==================== */
function renderAll() {
  updateHeaderUI();
  renderViewerScreen();
  if (isAdmin) {
    renderAdminSelectors();
    renderAdminLive();
    renderAdminTeams();
    renderAdminHistory();
    renderAdminDb();
  }
}

(async function init() {
  if (isSupabaseConnected) {
    try {
      const pulled = await window.TournamentDB.pullAllFromSupabase();
      if (pulled) {
        appData = pulled.data;
        liveState = pulled.live;
      }
    } catch (e) {
      console.warn("Initial cloud pull skipped:", e.message);
    }
  }
  setupRealtimeSubscription();
  renderAll();
})();
