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

// Viewer State
let viewerTab = "live"; // 'live' | 'team' | 'next'
let viewerPanel = "batting"; // 'batting' | 'bowling' (in Live Match tab)
let selectedViewerTeamId = appData.teams[0]?.id || "team-1";
let teamViewSubPanel = "batting"; // 'batting' | 'bowling' (in By Team tab)
let includeLiveInNextMatch = true;

// Admin State
let adminTab = "live"; // 'live' | 'teams' | 'history' | 'db'

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => el.classList.remove("show"), 2300);
}

function formatMatchLabel(num) {
  if (num <= 12) return `Match #${num}`;
  if (num === 13) return "Semi-Final 1 (M13)";
  if (num === 14) return "Semi-Final 2 (M14)";
  if (num === 15) return "Final (M15)";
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

/* ==================== SHARED HTML HELPERS FOR VIEWER ==================== */
function renderEligibleListHtml(items, badgeText, emptyText) {
  if (!items.length) return `<li class="muted" style="padding:0.4rem 0;">${emptyText}</li>`;
  return items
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
        <span class="badge badge-ok">${badgeText}</span>
      </li>
    `
    )
    .join("");
}

function renderBlockedAccordionsHtml(items, emptyText) {
  if (!items.length) return `<p class="muted">${emptyText}</p>`;
  return items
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
    .join("");
}

function renderTeamSelectorGrid(containerId) {
  const container = document.getElementById(containerId);
  if (!container) return;
  if (!appData.teams.some((t) => t.id === selectedViewerTeamId)) {
    selectedViewerTeamId = appData.teams[0]?.id || "";
  }
  container.innerHTML = appData.teams
    .map(
      (t) => `
      <button type="button" class="team-btn ${t.id === selectedViewerTeamId ? "active" : ""}" data-select-team="${t.id}">
        ${t.name}
      </button>
    `
    )
    .join("");

  container.querySelectorAll("[data-select-team]").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedViewerTeamId = btn.dataset.selectTeam;
      renderViewerScreen();
    });
  });
}

/* ==================== SCREEN 1: NORMAL USER (3 TABS) ==================== */
document.querySelectorAll("[data-viewer-tab]").forEach((btn) => {
  btn.addEventListener("click", () => {
    viewerTab = btn.dataset.viewerTab;
    document.querySelectorAll("[data-viewer-tab]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    renderViewerScreen();
  });
});

document.querySelectorAll("[data-viewer-panel]").forEach((btn) => {
  btn.addEventListener("click", () => {
    viewerPanel = btn.dataset.viewerPanel;
    document.querySelectorAll("[data-viewer-panel]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    renderViewerLiveTab();
  });
});

document.querySelectorAll("[data-team-subpanel]").forEach((btn) => {
  btn.addEventListener("click", () => {
    teamViewSubPanel = btn.dataset.teamSubpanel;
    document.querySelectorAll("[data-team-subpanel]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    renderViewerTeamTab();
  });
});

document.getElementById("nextIncludeLiveChk").addEventListener("change", (e) => {
  includeLiveInNextMatch = e.target.checked;
  renderViewerNextMatchTab();
});

function renderViewerScreen() {
  document.getElementById("vTab-live").classList.toggle("hidden", viewerTab !== "live");
  document.getElementById("vTab-team").classList.toggle("hidden", viewerTab !== "team");
  document.getElementById("vTab-next").classList.toggle("hidden", viewerTab !== "next");

  if (viewerTab === "live") renderViewerLiveTab();
  if (viewerTab === "team") renderViewerTeamTab();
  if (viewerTab === "next") renderViewerNextMatchTab();
}

/* --- VIEWER TAB 1: LIVE MATCH --- */
function renderViewerLiveTab() {
  const batTeam = appData.teams.find((t) => t.id === liveState.battingTeamId);
  const bowlTeam = appData.teams.find((t) => t.id === liveState.bowlingTeamId);

  document.getElementById("vMatchLabel").textContent = formatMatchLabel(liveState.matchNumber);
  document.getElementById("vInningsPill").textContent = `Innings ${liveState.currentInnings} of 2`;
  document.getElementById("vTeamsVersus").innerHTML = `${batTeam?.name || "Batting"} <span class="bat-tag">BATTING</span> <span class="muted">vs</span> ${bowlTeam?.name || "Bowling"}`;

  document.getElementById("vStatOvers").textContent = `${liveState.bowlingOvers.length}/8`;
  document.getElementById("vStatWickets").textContent = `${liveState.wickets}/7`;
  document.getElementById("vStatBatters").textContent = `${liveState.battingOrder.length}/8`;
  const distinctBowlers = new Set(liveState.bowlingOvers.map((o) => o.playerId));
  document.getElementById("vStatBowlers").textContent = `${distinctBowlers.size}/6+`;

  document.getElementById("viewerBattingCard").classList.toggle("hidden", viewerPanel !== "batting");
  document.getElementById("viewerBowlingCard").classList.toggle("hidden", viewerPanel !== "bowling");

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
  document.getElementById("vEligibleBatters").innerHTML = renderEligibleListHtml(
    eligibleBatters,
    "Can Bat",
    "No eligible batters remaining."
  );
  document.getElementById("vBlockedBattersCount").textContent = `${blockedBatters.length} · Tap to see why`;
  document.getElementById("vBlockedBatters").innerHTML = renderBlockedAccordionsHtml(
    blockedBatters,
    "No players blocked right now."
  );

  // Bowling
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
  document.getElementById("vEligibleBowlers").innerHTML = renderEligibleListHtml(
    eligibleBowlers,
    "Can Bowl",
    "All 8 overs completed."
  );
  document.getElementById("vBlockedBowlersCount").textContent = `${blockedBowlers.length} · Tap to see why`;
  document.getElementById("vBlockedBowlers").innerHTML = renderBlockedAccordionsHtml(
    blockedBowlers,
    "No bowlers blocked right now."
  );
}

/* --- VIEWER TAB 2: BY TEAM (BAT & BOWL FOR ANY SELECTED TEAM) --- */
function renderViewerTeamTab() {
  renderTeamSelectorGrid("vTeamSelectorGrid");

  const team = appData.teams.find((t) => t.id === selectedViewerTeamId);
  const roster = appData.players.filter((p) => p.team_id === selectedViewerTeamId);

  // Determine this team's live innings context (if they are in the current live match)
  let batOrder = [];
  let batContextText = `Pre-innings eligibility for ${formatMatchLabel(liveState.matchNumber)}`;
  let isLiveBatting = false;

  if (liveState.battingTeamId === selectedViewerTeamId) {
    batOrder = liveState.battingOrder || [];
    batContextText = `Live Batting · ${formatMatchLabel(liveState.matchNumber)} (Innings ${liveState.currentInnings})`;
    isLiveBatting = true;
  } else if (liveState.innings1Snapshot?.battingTeamId === selectedViewerTeamId) {
    batOrder = liveState.innings1Snapshot.battingOrder || [];
    batContextText = `Completed Innings 1 Batting · ${formatMatchLabel(liveState.matchNumber)}`;
  }

  let bowlOvers = [];
  let bowlContextText = `Pre-innings eligibility for ${formatMatchLabel(liveState.matchNumber)}`;
  let isLiveBowling = false;

  if (liveState.bowlingTeamId === selectedViewerTeamId) {
    bowlOvers = liveState.bowlingOvers || [];
    bowlContextText = `Live Bowling · ${formatMatchLabel(liveState.matchNumber)} (Innings ${liveState.currentInnings})`;
    isLiveBowling = true;
  } else if (liveState.innings1Snapshot?.bowlingTeamId === selectedViewerTeamId) {
    bowlOvers = liveState.innings1Snapshot.bowlingOvers || [];
    bowlContextText = `Completed Innings 1 Bowling · ${formatMatchLabel(liveState.matchNumber)}`;
  }

  const statusPill = document.getElementById("vTeamLiveStatus");
  if (isLiveBatting) {
    statusPill.textContent = "Currently Batting (Live)";
    statusPill.className = "status-pill live";
  } else if (isLiveBowling) {
    statusPill.textContent = "Currently Bowling (Live)";
    statusPill.className = "status-pill live";
  } else {
    statusPill.textContent = `Checking for ${formatMatchLabel(liveState.matchNumber)}`;
    statusPill.className = "status-pill";
  }

  document.getElementById("vTeamSelectedTitle").textContent = team?.name || "Team";
  document.getElementById("vTeamBattingCard").classList.toggle("hidden", teamViewSubPanel !== "batting");
  document.getElementById("vTeamBowlingCard").classList.toggle("hidden", teamViewSubPanel !== "bowling");

  // Batting evaluation for selected team
  const batEval = window.TournamentRulesEngine.evaluateNextBatters({
    roster,
    teamId: selectedViewerTeamId,
    currentMatchNumber: liveState.matchNumber,
    matchRecords: appData.matchRecords,
    currentBattingOrder: batOrder,
    enforce34Pair: liveState.enforce34Pair,
    teams: appData.teams,
  });

  document.getElementById("vtBatContext").textContent = batContextText;
  document.getElementById("vtBattingRule").textContent = batEval.ruleNote;
  document.getElementById("vtBattingOrder").innerHTML = batOrder.length
    ? batOrder
        .map((b) => {
          const p = roster.find((pl) => pl.id === b.playerId);
          return `<span class="pill">#${b.position} ${p?.name || "?"} (${p?.category})</span>`;
        })
        .join("")
    : `<span class="muted">No batters logged in this innings yet.</span>`;

  const tEligBat = batEval.players.filter((x) => x.eligible);
  const tBlockBat = batEval.players.filter((x) => !x.eligible);
  document.getElementById("vtEligBatCount").textContent = `${tEligBat.length} eligible`;
  document.getElementById("vtEligBatList").innerHTML = renderEligibleListHtml(
    tEligBat,
    "Can Bat",
    "No eligible batters remaining."
  );
  document.getElementById("vtBlockBatCount").textContent = `${tBlockBat.length} · Tap to see why`;
  document.getElementById("vtBlockBatList").innerHTML = renderBlockedAccordionsHtml(
    tBlockBat,
    "No players blocked for batting."
  );

  // Bowling evaluation for selected team
  const bowlEval = window.TournamentRulesEngine.evaluateNextBowlers({
    roster,
    teamId: selectedViewerTeamId,
    currentMatchNumber: liveState.matchNumber,
    matchRecords: appData.matchRecords,
    currentBowlingOvers: bowlOvers,
    teams: appData.teams,
  });

  document.getElementById("vtBowlContext").textContent = bowlContextText;
  document.getElementById("vtBowlingRule").textContent = bowlEval.ruleNote;
  document.getElementById("vtCompletedOvers").innerHTML = bowlOvers.length
    ? bowlOvers
        .map((o) => {
          const p = roster.find((pl) => pl.id === o.playerId);
          return `<span class="pill">Ov ${o.overNumber}: ${p?.name || "?"} (${p?.category})</span>`;
        })
        .join("")
    : `<span class="muted">No overs bowled in this innings yet.</span>`;

  const tEligBowl = bowlEval.players.filter((x) => x.eligible);
  const tBlockBowl = bowlEval.players.filter((x) => !x.eligible);
  document.getElementById("vtEligBowlCount").textContent = `${tEligBowl.length} eligible`;
  document.getElementById("vtEligBowlList").innerHTML = renderEligibleListHtml(
    tEligBowl,
    "Can Bowl",
    "All 8 overs completed."
  );
  document.getElementById("vtBlockBowlCount").textContent = `${tBlockBowl.length} · Tap to see why`;
  document.getElementById("vtBlockBowlList").innerHTML = renderBlockedAccordionsHtml(
    tBlockBowl,
    "No bowlers blocked right now."
  );
}

/* --- VIEWER TAB 3: NEXT MATCH PLANNER (WHAT PLAYERS CAN DO WHAT) --- */
function renderViewerNextMatchTab() {
  renderTeamSelectorGrid("vNextTeamSelectorGrid");

  const team = appData.teams.find((t) => t.id === selectedViewerTeamId);
  const roster = appData.players.filter((p) => p.team_id === selectedViewerTeamId);
  const liveActive = window.TournamentRulesEngine.hasLiveActivity(liveState);

  const liveToggleWrap = document.getElementById("nextIncludeLiveWrap");
  liveToggleWrap.classList.toggle("hidden", !liveActive);
  document.getElementById("nextIncludeLiveChk").checked = includeLiveInNextMatch;
  document.getElementById("nextLiveMatchNumSpan").textContent = formatMatchLabel(liveState.matchNumber);

  // Target match number: if live match is active & included, preview match AFTER live match;
  // otherwise preview the upcoming next match from DB.
  const dbNextMatch = window.TournamentRulesEngine.getNextMatchNumber(appData.matchRecords);
  const targetMatchNum =
    liveActive && includeLiveInNextMatch ? Math.min(15, Number(liveState.matchNumber) + 1) : dbNextMatch;

  const recordsForProjection = window.TournamentRulesEngine.buildProjectedRecords(
    appData.matchRecords,
    liveState,
    liveActive && includeLiveInNextMatch
  );

  const opCooldown = window.TournamentRulesEngine.getOpenerCooldownDetails(
    selectedViewerTeamId,
    targetMatchNum,
    recordsForProjection,
    appData.teams
  );
  const ovCooldown = window.TournamentRulesEngine.getTwoOverCooldownDetails(
    selectedViewerTeamId,
    targetMatchNum,
    recordsForProjection,
    appData.teams
  );

  document.getElementById("vNextTitle").textContent = `${team?.name || "Team"} · ${formatMatchLabel(targetMatchNum)}`;
  document.getElementById("vNextSubtitle").textContent =
    liveActive && includeLiveInNextMatch
      ? `Projected after ongoing ${formatMatchLabel(liveState.matchNumber)} finishes.`
      : `Based on saved completed matches in database.`;

  // Summary counts
  const top4Ok = roster.filter((p) => !opCooldown.has(p.id));
  const top4A = top4Ok.filter((p) => p.category === "A").length;
  const top4B = top4Ok.filter((p) => p.category === "B").length;

  const twoOvOk = roster.filter((p) => !ovCooldown.has(p.id));
  const twoOvA = twoOvOk.filter((p) => p.category === "A").length;
  const twoOvB = twoOvOk.filter((p) => p.category === "B").length;

  document.getElementById("vNextTop4Summary").textContent = `${top4Ok.length} / ${roster.length} Players`;
  document.getElementById("vNextTop4Cat").textContent = `Cat A: ${top4A} · Cat B: ${top4B}`;
  document.getElementById("vNext2OvSummary").textContent = `${twoOvOk.length} / ${roster.length} Players`;
  document.getElementById("vNext2OvCat").textContent = `Cat A: ${twoOvA} · Cat B: ${twoOvB}`;

  // Sort: fully unrestricted players first, then players with restrictions
  const rows = roster
    .map((p) => ({
      player: p,
      op: opCooldown.get(p.id) || null,
      ov: ovCooldown.get(p.id) || null,
    }))
    .sort((a, b) => Number(Boolean(a.op || a.ov)) - Number(Boolean(b.op || b.ov)));

  document.getElementById("vNextPlayerList").innerHTML = rows
    .map(({ player, op, ov }) => {
      const batChip = op
        ? `<span class="chip chip-block">🚫 Bat #5–#8 Only (M${op.matchNumber} · ${op.matchesServed}/2 served)</span>`
        : `<span class="chip chip-ok">✅ Can Open / Top-4 (#1–#4)</span>`;
      const bowlChip = ov
        ? `<span class="chip chip-warn">⚠️ Bowl Max 1 Over (2 ov in M${ov.matchNumber})</span>`
        : `<span class="chip chip-ok">✅ Can Bowl 2 Overs</span>`;

      if (!op && !ov) {
        return `
          <div class="next-player-card all-clear">
            <div class="space-between">
              <div class="player-name">
                ${player.name}
                <span class="badge ${player.category === "A" ? "badge-a" : "badge-b"}">Cat ${player.category}</span>
                ${player.is_captain ? '<span class="badge badge-cap">C</span>' : ""}
              </div>
              <span class="badge badge-ok">No Limits</span>
            </div>
            <div class="next-chips">${batChip}${bowlChip}</div>
          </div>
        `;
      }

      const reasons = [];
      if (op) {
        reasons.push(
          `<strong>Batting (#5–#8 only):</strong> Opened at #${op.position} in <strong>Match #${op.matchNumber} vs ${op.opponentName}</strong> (${op.matchesServed}/2 cooldown matches served). Unlocks after 2 wickets fall.`
        );
      }
      if (ov) {
        reasons.push(
          `<strong>Bowling (Max 1 over):</strong> Bowled 2 overs (Overs #${ov.overs.join(", #")}) in team's last match (<strong>Match #${ov.matchNumber} vs ${ov.opponentName}</strong>). Can still bowl 1 over.`
        );
      }

      return `
        <details class="blocked-accordion next-acc">
          <summary>
            <div style="flex:1;">
              <div class="player-name">
                ${player.name}
                <span class="badge ${player.category === "A" ? "badge-a" : "badge-b"}">Cat ${player.category}</span>
                ${player.is_captain ? '<span class="badge badge-cap">C</span>' : ""}
              </div>
              <div class="next-chips">${batChip}${bowlChip}</div>
            </div>
            <span class="acc-chevron">▼</span>
          </summary>
          <div class="acc-body">${reasons.join("<br/><br/>")}</div>
        </details>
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
  document.getElementById("aStatBowlers").textContent = `${distinctBowlers.size}/6+`;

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
          <td>${op ? `<span class="badge badge-block">#5–#8 (M${op.matchNumber} · ${op.matchesServed}/2)</span>` : '<span class="badge badge-ok">Top-4 OK</span>'}</td>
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
