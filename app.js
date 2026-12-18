const ADMIN_USER = "spl26";
const ADMIN_PASS = "thankyou";
const ADMIN_SESSION_KEY = "spl26_admin_logged_in";

let appData = window.TournamentDB.loadLocalData();
let liveState = window.TournamentDB.loadLocalLive(
  appData.teams,
  window.TournamentRulesEngine.getNextMatchNumber(appData.matchRecords)
);
let isSupabaseConnected = window.TournamentDB.initSupabase();
let isAdmin = sessionStorage.getItem(ADMIN_SESSION_KEY) === "1";
let viewerPanel = "batting"; // 'batting' | 'bowling'
let adminTab = "live"; // 'live' | 'teams' | 'history' | 'db'

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => el.classList.remove("show"), 2300);
}

function formatMatchLabel(num) {
  if (num <= 6) return `Match #${num}`;
  if (num === 7) return "Semi-Final 1 (M7)";
  if (num === 8) return "Semi-Final 2 (M8)";
  if (num === 9) return "Final (M9)";
  return `Match #${num}`;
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
    showToast("Admin mode unlocked");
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

/* ==================== SCREEN 1: VIEWER (READ MODE + ACCORDIONS) ==================== */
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

  document.getElementById("vMatchLabel").textContent = formatMatchLabel(liveState.matchNumber);
  document.getElementById("vInningsPill").textContent = `Innings ${liveState.currentInnings} of 2`;
  document.getElementById("vTeamsVersus").innerHTML = `${batTeam?.name || "Batting"} <span class="bat-tag">BATTING</span> <span class="muted">vs</span> ${bowlTeam?.name || "Bowling"}`;

  document.getElementById("vStatOvers").textContent = `${liveState.bowlingOvers.length}/8`;
  document.getElementById("vStatWickets").textContent = `${liveState.wickets}/7`;
  document.getElementById("vStatBatters").textContent = `${liveState.battingOrder.length}/8`;
  const distinctBowlers = new Set(liveState.bowlingOvers.map((o) => o.playerId));
  document.getElementById("vStatBowlers").textContent = `${distinctBowlers.size}/6`;

  document.getElementById("viewerBattingCard").classList.toggle("hidden", viewerPanel !== "batting");
  document.getElementById("viewerBowlingCard").classList.toggle("hidden", viewerPanel !== "bowling");

  // --- Batting Evaluation ---
  const batRoster = appData.players.filter((p) => p.team_id === liveState.battingTeamId);
  const batEval = window.TournamentRulesEngine.evaluateNextBatters({
    roster: batRoster,
    teamId: liveState.battingTeamId,
    currentMatchNumber: liveState.matchNumber,
    matchRecords: appData.matchRecords,
    currentBattingOrder: liveState.battingOrder,
    enforce34Pair: liveState.enforce34Pair,
    teams: appData.teams,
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

  const eligibleBatters = batEval.players.filter((x) => x.eligible);
  const blockedBatters = batEval.players.filter((x) => !x.eligible);

  document.getElementById("vEligibleBattersCount").textContent = `${eligibleBatters.length} eligible`;
  document.getElementById("vEligibleBatters").innerHTML = eligibleBatters.length
    ? eligibleBatters
        .map(
          ({ player, shortReason }) => `
        <li class="player-item eligible">
          <div>
            <div class="player-name">
              ${player.name}
              <span class="badge ${player.category === "A" ? "badge-a" : "badge-b"}">Cat ${player.category}</span>
              ${player.is_captain ? '<span class="badge badge-cap">C</span>' : ""}
            </div>
            <div class="player-reason">${shortReason}</div>
          </div>
          <span class="badge badge-ok">Can Bat</span>
        </li>
      `
        )
        .join("")
    : `<li class="muted" style="padding:0.4rem 0;">No eligible batters remaining.</li>`;

  document.getElementById("vBlockedBattersCount").textContent = `${blockedBatters.length} · Tap to see why`;
  document.getElementById("vBlockedBatters").innerHTML = blockedBatters.length
    ? blockedBatters
        .map(
          ({ player, shortReason, detailExplanation }) => `
        <details class="blocked-accordion">
          <summary>
            <div>
              <div class="player-name">
                ${player.name}
                <span class="badge ${player.category === "A" ? "badge-a" : "badge-b"}">Cat ${player.category}</span>
                ${player.is_captain ? '<span class="badge badge-cap">C</span>' : ""}
              </div>
              <div class="player-reason">${shortReason}</div>
            </div>
            <div>
              <span class="badge badge-block">Blocked</span>
              <span class="acc-chevron">▼</span>
            </div>
          </summary>
          <div class="acc-body">${detailExplanation}</div>
        </details>
      `
        )
        .join("")
    : `<p class="muted">No players blocked right now.</p>`;

  // --- Bowling Evaluation ---
  const bowlRoster = appData.players.filter((p) => p.team_id === liveState.bowlingTeamId);
  const bowlEval = window.TournamentRulesEngine.evaluateNextBowlers({
    roster: bowlRoster,
    teamId: liveState.bowlingTeamId,
    currentMatchNumber: liveState.matchNumber,
    matchRecords: appData.matchRecords,
    currentBowlingOvers: liveState.bowlingOvers,
    teams: appData.teams,
  });

  document.getElementById("vBowlTeamName").textContent = bowlTeam?.name || "";
  document.getElementById("vBowlingRule").textContent = bowlEval.ruleNote;
  document.getElementById("vCompletedOvers").innerHTML = liveState.bowlingOvers.length
    ? liveState.bowlingOvers
        .map((o) => {
          const p = bowlRoster.find((pl) => pl.id === o.playerId);
          return `<span class="pill">Ov ${o.overNumber}: ${p?.name || "?"} (${p?.category})</span>`;
        })
        .join("")
    : `<span class="muted">No overs bowled yet.</span>`;

  const eligibleBowlers = bowlEval.players.filter((x) => x.eligible);
  const blockedBowlers = bowlEval.players.filter((x) => !x.eligible);

  document.getElementById("vEligibleBowlersCount").textContent = `${eligibleBowlers.length} eligible`;
  document.getElementById("vEligibleBowlers").innerHTML = eligibleBowlers.length
    ? eligibleBowlers
        .map(
          ({ player, shortReason }) => `
        <li class="player-item eligible">
          <div>
            <div class="player-name">
              ${player.name}
              <span class="badge ${player.category === "A" ? "badge-a" : "badge-b"}">Cat ${player.category}</span>
              ${player.is_captain ? '<span class="badge badge-cap">C</span>' : ""}
            </div>
            <div class="player-reason">${shortReason}</div>
          </div>
          <span class="badge badge-ok">Can Bowl</span>
        </li>
      `
        )
        .join("")
    : `<li class="muted" style="padding:0.4rem 0;">All 8 overs completed.</li>`;

  document.getElementById("vBlockedBowlersCount").textContent = `${blockedBowlers.length} · Tap to see why`;
  document.getElementById("vBlockedBowlers").innerHTML = blockedBowlers.length
    ? blockedBowlers
        .map(
          ({ player, shortReason, detailExplanation }) => `
        <details class="blocked-accordion">
          <summary>
            <div>
              <div class="player-name">
                ${player.name}
                <span class="badge ${player.category === "A" ? "badge-a" : "badge-b"}">Cat ${player.category}</span>
                ${player.is_captain ? '<span class="badge badge-cap">C</span>' : ""}
              </div>
              <div class="player-reason">${shortReason}</div>
            </div>
            <div>
              <span class="badge badge-block">Blocked</span>
              <span class="acc-chevron">▼</span>
            </div>
          </summary>
          <div class="acc-body">${detailExplanation}</div>
        </details>
      `
        )
        .join("")
    : `<p class="muted">No bowlers blocked right now.</p>`;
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

/* ==================== ADMIN: 2-INNINGS MATCH SETUP & LIVE CONTROLS ==================== */
function renderAdminSelectors() {
  const opts = appData.teams.map((t) => `<option value="${t.id}">${t.name}</option>`).join("");
  const batFirstSel = document.getElementById("aBatFirstTeam");
  const bowlFirstSel = document.getElementById("aBowlFirstTeam");
  const cdSel = document.getElementById("cooldownTeamSelect");

  batFirstSel.innerHTML = opts;
  bowlFirstSel.innerHTML = opts;
  cdSel.innerHTML = opts;

  document.getElementById("aMatchNum").value = String(liveState.matchNumber);
  batFirstSel.value = liveState.team1Id;
  bowlFirstSel.value = liveState.team2Id;
  document.getElementById("aEnforce34").checked = !!liveState.enforce34Pair;

  // Lock team dropdowns during Innings 2 so teams stay paired cleanly
  const isInnings2 = liveState.currentInnings === 2;
  batFirstSel.disabled = isInnings2;
  bowlFirstSel.disabled = isInnings2;
  document.getElementById("aMatchNum").disabled = isInnings2;
}

document.getElementById("aMatchNum").addEventListener("change", (e) => {
  liveState.matchNumber = Number(e.target.value);
  syncLiveChange();
});

document.getElementById("aBatFirstTeam").addEventListener("change", (e) => {
  liveState.team1Id = e.target.value;
  if (liveState.team2Id === liveState.team1Id) {
    const other = appData.teams.find((t) => t.id !== liveState.team1Id);
    if (other) liveState.team2Id = other.id;
  }
  liveState.battingTeamId = liveState.team1Id;
  liveState.bowlingTeamId = liveState.team2Id;
  liveState.battingOrder = [];
  liveState.wickets = 0;
  liveState.bowlingOvers = [];
  syncLiveChange();
});

document.getElementById("aBowlFirstTeam").addEventListener("change", (e) => {
  liveState.team2Id = e.target.value;
  if (liveState.team1Id === liveState.team2Id) {
    const other = appData.teams.find((t) => t.id !== liveState.team2Id);
    if (other) liveState.team1Id = other.id;
  }
  liveState.battingTeamId = liveState.team1Id;
  liveState.bowlingTeamId = liveState.team2Id;
  liveState.battingOrder = [];
  liveState.wickets = 0;
  liveState.bowlingOvers = [];
  syncLiveChange();
});

document.getElementById("aEnforce34").addEventListener("change", (e) => {
  liveState.enforce34Pair = e.target.checked;
  syncLiveChange();
});

// Switch Innings 1 -> Innings 2
document.getElementById("aStartInnings2Btn").addEventListener("click", () => {
  if (liveState.team1Id === liveState.team2Id) {
    return showToast("Select two different teams!");
  }
  if (!liveState.battingOrder.length && !liveState.bowlingOvers.length) {
    return showToast("Log Innings 1 data before starting Innings 2");
  }
  liveState.innings1Snapshot = {
    battingTeamId: liveState.battingTeamId,
    bowlingTeamId: liveState.bowlingTeamId,
    battingOrder: [...liveState.battingOrder],
    wickets: liveState.wickets,
    bowlingOvers: [...liveState.bowlingOvers],
  };
  liveState.currentInnings = 2;
  liveState.battingTeamId = liveState.team2Id;
  liveState.bowlingTeamId = liveState.team1Id;
  liveState.battingOrder = [];
  liveState.wickets = 0;
  liveState.bowlingOvers = [];
  syncLiveChange();
  showToast("Innings 2 started — teams swapped!");
});

// Retract back to Innings 1 (if clicked by mistake)
document.getElementById("aBackToInnings1Btn").addEventListener("click", () => {
  if (!liveState.innings1Snapshot) return;
  if (
    (liveState.battingOrder.length > 0 || liveState.bowlingOvers.length > 0) &&
    !confirm("Going back to Innings 1 will discard Innings 2 entries. Continue?")
  ) {
    return;
  }
  const snap = liveState.innings1Snapshot;
  liveState.currentInnings = 1;
  liveState.battingTeamId = snap.battingTeamId;
  liveState.bowlingTeamId = snap.bowlingTeamId;
  liveState.battingOrder = [...snap.battingOrder];
  liveState.wickets = snap.wickets;
  liveState.bowlingOvers = [...snap.bowlingOvers];
  liveState.innings1Snapshot = null;
  syncLiveChange();
  showToast("Returned to Innings 1");
});

// Finish Match (Saves BOTH innings to DB and advances to next match #)
document.getElementById("aFinishMatchBtn").addEventListener("click", async () => {
  if (liveState.currentInnings !== 2 || !liveState.innings1Snapshot) {
    return showToast("Complete both innings before finishing the match");
  }
  const nowTs = Date.now();
  const snap1 = liveState.innings1Snapshot;

  const rec1 = {
    id: `m${liveState.matchNumber}-inn1-${snap1.battingTeamId}-${nowTs}`,
    match_number: liveState.matchNumber,
    batting_team_id: snap1.battingTeamId,
    bowling_team_id: snap1.bowlingTeamId,
    batting_order: [...snap1.battingOrder],
    bowling_overs: [...snap1.bowlingOvers],
    created_at: new Date().toISOString(),
  };

  const rec2 = {
    id: `m${liveState.matchNumber}-inn2-${liveState.battingTeamId}-${nowTs + 1}`,
    match_number: liveState.matchNumber,
    batting_team_id: liveState.battingTeamId,
    bowling_team_id: liveState.bowlingTeamId,
    batting_order: [...liveState.battingOrder],
    bowling_overs: [...liveState.bowlingOvers],
    created_at: new Date().toISOString(),
  };

  appData.matchRecords.push(rec1, rec2);

  const nextMatchNum = window.TournamentRulesEngine.getNextMatchNumber(appData.matchRecords);
  liveState = window.TournamentDB.createFreshLiveState(appData.teams, nextMatchNum);

  await syncStaticAndLive();
  showToast(`Match #${rec1.match_number} completed! Ready for Match #${nextMatchNum}`);
});

document.getElementById("aClearInningsBtn").addEventListener("click", () => {
  if (!confirm(`Clear current Innings ${liveState.currentInnings} entries?`)) return;
  liveState.battingOrder = [];
  liveState.wickets = 0;
  liveState.bowlingOvers = [];
  syncLiveChange();
  showToast("Current innings cleared");
});

// Batting controls + Undo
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

// Bowling Undo (Over-by-over only — no ball buttons!)
document.getElementById("aUndoOverBtn").addEventListener("click", () => {
  if (!liveState.bowlingOvers.length) return showToast("No over to retract");
  const removed = liveState.bowlingOvers.pop();
  syncLiveChange();
  showToast(`Over #${removed.overNumber} retracted`);
});

function renderAdminLive() {
  const batTeam = appData.teams.find((t) => t.id === liveState.battingTeamId);
  const bowlTeam = appData.teams.find((t) => t.id === liveState.bowlingTeamId);

  document.getElementById("aInningsBanner").textContent = `Innings ${liveState.currentInnings} of 2 · ${batTeam?.name || ""} Batting vs ${bowlTeam?.name || ""} Bowling`;
  document.getElementById("aStartInnings2Btn").classList.toggle("hidden", liveState.currentInnings !== 1);
  document.getElementById("aBackToInnings1Btn").classList.toggle("hidden", liveState.currentInnings !== 2);
  document.getElementById("aFinishMatchBtn").classList.toggle("hidden", liveState.currentInnings !== 2);

  document.getElementById("aStatOvers").textContent = `${liveState.bowlingOvers.length}/8`;
  document.getElementById("aStatWickets").textContent = `${liveState.wickets}/7`;
  document.getElementById("aStatBatters").textContent = `${liveState.battingOrder.length}/8`;
  const distinctBowlers = new Set(liveState.bowlingOvers.map((o) => o.playerId));
  document.getElementById("aStatBowlers").textContent = `${distinctBowlers.size}/6`;

  // Batting
  const batRoster = appData.players.filter((p) => p.team_id === liveState.battingTeamId);
  const batEval = window.TournamentRulesEngine.evaluateNextBatters({
    roster: batRoster,
    teamId: liveState.battingTeamId,
    currentMatchNumber: liveState.matchNumber,
    matchRecords: appData.matchRecords,
    currentBattingOrder: liveState.battingOrder,
    enforce34Pair: liveState.enforce34Pair,
    teams: appData.teams,
  });

  document.getElementById("aBatTeamLabel").textContent = batTeam?.name || "";
  document.getElementById("aBattingRule").textContent = batEval.ruleNote;
  document.getElementById("aBattingOrder").innerHTML = liveState.battingOrder.length
    ? liveState.battingOrder
        .map((b) => {
          const p = batRoster.find((pl) => pl.id === b.playerId);
          return `<span class="pill">#${b.position} ${p?.name || "?"}</span>`;
        })
        .join("")
    : `<span class="muted">Tap an eligible player below to send Opener #1 & #2.</span>`;

  const batUl = document.getElementById("aEligibleBatters");
  batUl.innerHTML = "";
  batEval.players.forEach(({ player, eligible, shortReason }) => {
    const li = document.createElement("li");
    li.className = `player-item ${eligible ? "eligible" : "blocked"}`;
    li.innerHTML = `
      <div>
        <div class="player-name">
          ${player.name}
          <span class="badge ${player.category === "A" ? "badge-a" : "badge-b"}">Cat ${player.category}</span>
        </div>
        <div class="player-reason">${shortReason}</div>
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

  // Bowling (1-tap per over!)
  const bowlRoster = appData.players.filter((p) => p.team_id === liveState.bowlingTeamId);
  const bowlEval = window.TournamentRulesEngine.evaluateNextBowlers({
    roster: bowlRoster,
    teamId: liveState.bowlingTeamId,
    currentMatchNumber: liveState.matchNumber,
    matchRecords: appData.matchRecords,
    currentBowlingOvers: liveState.bowlingOvers,
    teams: appData.teams,
  });

  document.getElementById("aBowlTeamLabel").textContent = bowlTeam?.name || "";
  document.getElementById("aBowlingRule").textContent = bowlEval.ruleNote;
  document.getElementById("aCompletedOvers").innerHTML = liveState.bowlingOvers.length
    ? liveState.bowlingOvers
        .map((o) => {
          const p = bowlRoster.find((pl) => pl.id === o.playerId);
          return `<span class="pill">Ov ${o.overNumber}: ${p?.name || "?"}</span>`;
        })
        .join("")
    : `<span class="muted">Tap a bowler below to log Over #1.</span>`;

  const bowlUl = document.getElementById("aEligibleBowlers");
  bowlUl.innerHTML = "";
  bowlEval.players.forEach(({ player, eligible, shortReason }) => {
    const li = document.createElement("li");
    li.className = `player-item ${eligible ? "eligible" : "blocked"}`;
    li.innerHTML = `
      <div>
        <div class="player-name">
          ${player.name}
          <span class="badge ${player.category === "A" ? "badge-a" : "badge-b"}">Cat ${player.category}</span>
        </div>
        <div class="player-reason">${shortReason}</div>
      </div>
      <button class="btn btn-sm" ${eligible ? "" : "disabled"}>Log Ov #${bowlEval.nextOver}</button>
    `;
    if (eligible) {
      li.querySelector("button").addEventListener("click", () => {
        liveState.bowlingOvers.push({ overNumber: bowlEval.nextOver, playerId: player.id });
        syncLiveChange();
        showToast(`Over #${bowlEval.nextOver} logged (${player.name})`);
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
        <span class="muted">Cat A: ${roster.filter((p) => p.category === "A").length} · Cat B: ${roster.filter((p) => p.category === "B").length}</span>
      </div>
      <ul class="player-list">
        ${roster
          .map(
            (p) => `
          <li class="player-item">
            <input type="text" value="${p.name}" data-player-id="${p.id}" style="flex:1; min-width:110px;" />
            <div class="row" style="gap:0.3rem;">
              <button class="btn btn-sm ${p.category === "A" ? "btn-accent" : "btn-secondary"}" data-cat-id="${p.id}">Cat ${p.category}</button>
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
        showToast("Team name saved");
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

/* ==================== ADMIN: HISTORY & COOLDOWNS ==================== */
function renderAdminHistory() {
  const teamId = document.getElementById("cooldownTeamSelect").value || appData.teams[0]?.id;
  const nextMatchNum = window.TournamentRulesEngine.getNextMatchNumber(appData.matchRecords);
  const cdMatchSel = document.getElementById("cooldownMatchSelect");
  if (!cdMatchSel.dataset.userTouched) {
    cdMatchSel.value = String(nextMatchNum);
  }
  const matchNum = Number(cdMatchSel.value || nextMatchNum);
  const roster = appData.players.filter((p) => p.team_id === teamId);

  const opBlocked = window.TournamentRulesEngine.getOpenerCooldownDetails(teamId, matchNum, appData.matchRecords, appData.teams);
  const ovBlocked = window.TournamentRulesEngine.getTwoOverCooldownDetails(teamId, matchNum, appData.matchRecords, appData.teams);

  document.getElementById("cooldownTableBody").innerHTML = roster
    .map((p) => {
      const op = opBlocked.get(p.id);
      const ov = ovBlocked.get(p.id);
      return `
        <tr>
          <td><strong>${p.name}</strong></td>
          <td><span class="badge ${p.category === "A" ? "badge-a" : "badge-b"}">${p.category}</span></td>
          <td>${op ? `<span class="badge badge-block">#5–#8 (M${op.matchNumber})</span>` : '<span class="badge badge-ok">Top-4 OK</span>'}</td>
          <td>${ov ? `<span class="badge badge-block">Max 1 (M${ov.matchNumber})</span>` : '<span class="badge badge-ok">2 Ov OK</span>'}</td>
        </tr>
      `;
    })
    .join("");

  const histEl = document.getElementById("aMatchHistoryList");
  if (!appData.matchRecords.length) {
    histEl.innerHTML = `<p class="muted">No completed matches saved yet.</p>`;
    return;
  }

  // Group innings by match_number for clean display
  const grouped = new Map();
  appData.matchRecords.forEach((m) => {
    if (!grouped.has(m.match_number)) grouped.set(m.match_number, []);
    grouped.get(m.match_number).push(m);
  });

  const sortedMatchNums = [...grouped.keys()].sort((a, b) => b - a);
  histEl.innerHTML = sortedMatchNums
    .map((mNum) => {
      const inningsList = grouped.get(mNum);
      const inningsHtml = inningsList
        .map((m, idx) => {
          const batT = appData.teams.find((t) => t.id === m.batting_team_id)?.name || m.batting_team_id;
          const bowlT = appData.teams.find((t) => t.id === m.bowling_team_id)?.name || m.bowling_team_id;
          return `
            <div style="margin-top:0.55rem; padding-top:0.55rem; border-top:1px dashed var(--border);">
              <div class="space-between">
                <span style="font-weight:700; font-size:0.84rem;">Innings ${idx + 1}: ${batT} (Bat) vs ${bowlT} (Bowl)</span>
                <button class="btn btn-sm btn-secondary" data-del-rec="${m.id}">Delete Inn</button>
              </div>
              <div class="pill-list">
                ${(m.batting_order || []).map((b) => `<span class="pill">#${b.position} ${appData.players.find((p) => p.id === b.playerId)?.name || "?"}</span>`).join("") || '<span class="muted">No batting logged</span>'}
              </div>
              <div class="pill-list">
                ${(m.bowling_overs || []).map((o) => `<span class="pill">Ov ${o.overNumber}: ${appData.players.find((p) => p.id === o.playerId)?.name || "?"}</span>`).join("") || '<span class="muted">No overs logged</span>'}
              </div>
            </div>
          `;
        })
        .join("");

      return `
        <div class="card" style="background:var(--surface-soft); margin-bottom:0.75rem;">
          <div class="space-between">
            <strong>${formatMatchLabel(mNum)}</strong>
            <button class="btn btn-sm btn-danger" data-del-matchnum="${mNum}">Delete Match</button>
          </div>
          ${inningsHtml}
        </div>
      `;
    })
    .join("");

  histEl.querySelectorAll("[data-del-matchnum]").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      const mNum = Number(e.target.dataset.delMatchnum);
      if (!confirm(`Delete all innings for Match #${mNum}?`)) return;
      appData.matchRecords = appData.matchRecords.filter((m) => Number(m.match_number) !== mNum);
      await window.TournamentDB.deleteMatchRecordsByNumberCloud(mNum);
      await syncStaticAndLive();
      showToast(`Match #${mNum} deleted`);
    });
  });

  histEl.querySelectorAll("[data-del-rec]").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      const id = e.target.dataset.delRec;
      appData.matchRecords = appData.matchRecords.filter((m) => m.id !== id);
      await window.TournamentDB.deleteSingleMatchRecordCloud(id);
      await syncStaticAndLive();
      showToast("Innings record deleted");
    });
  });
}

document.getElementById("cooldownTeamSelect").addEventListener("change", renderAdminHistory);
document.getElementById("cooldownMatchSelect").addEventListener("change", (e) => {
  e.target.dataset.userTouched = "1";
  renderAdminHistory();
});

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
    showToast("Connected & synced!");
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
      showToast("No cloud teams found yet");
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
