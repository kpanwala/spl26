/**
 * SPL26 Tournament Rules Engine (v5)
 * - Cooldowns are counted per match played by the respective team (even if a player did not bat
 *   because openers finished with 0 wickets down — that match still counts as 1 cooldown match served!).
 * - Supports 6, 7, or 8 bowlers (minimum 6 distinct bowlers).
 * - Max 2 overs per bowler; at most 1 Cat A and 1 Cat B bowler can bowl 2 overs each.
 * - Includes live-aware projection helper for the Normal User "Next Match" planner tab.
 */

window.TournamentRulesEngine = {
  getNextMatchNumber(matchRecords) {
    if (!matchRecords || !matchRecords.length) return 1;
    const maxNum = Math.max(...matchRecords.map((m) => Number(m.match_number) || 0));
    return Math.min(15, maxNum + 1);
  },

  getTeamName(teams, teamId) {
    return (teams || []).find((t) => t.id === teamId)?.name || teamId;
  },

  hasLiveActivity(liveState) {
    if (!liveState) return false;
    return Boolean(
      liveState.innings1Snapshot ||
        (liveState.battingOrder && liveState.battingOrder.length > 0) ||
        (liveState.bowlingOvers && liveState.bowlingOvers.length > 0)
    );
  },

  /**
   * Builds a combined matchRecords array including the ongoing live match as virtual records
   * so users can preview Next Match eligibility even before the admin taps "Finish Match".
   */
  buildProjectedRecords(matchRecords, liveState, includeLive = true) {
    const base = [...(matchRecords || [])];
    if (!includeLive || !this.hasLiveActivity(liveState)) return base;

    const mNum = Number(liveState.matchNumber);
    // Avoid duplicating if already saved for this match number
    const filtered = base.filter((m) => Number(m.match_number) !== mNum);

    if (liveState.innings1Snapshot) {
      const s1 = liveState.innings1Snapshot;
      filtered.push({
        id: `live-proj-inn1-${mNum}`,
        match_number: mNum,
        batting_team_id: s1.battingTeamId,
        bowling_team_id: s1.bowlingTeamId,
        batting_order: [...(s1.battingOrder || [])],
        bowling_overs: [...(s1.bowlingOvers || [])],
      });
    }

    if ((liveState.battingOrder || []).length > 0 || (liveState.bowlingOvers || []).length > 0) {
      filtered.push({
        id: `live-proj-curr-${mNum}`,
        match_number: mNum,
        batting_team_id: liveState.battingTeamId,
        bowling_team_id: liveState.bowlingTeamId,
        batting_order: [...(liveState.battingOrder || [])],
        bowling_overs: [...(liveState.bowlingOvers || [])],
      });
    } else if (liveState.innings1Snapshot) {
      // Innings 2 just started with 0 logs yet — still register the reverse pairing as part of Match mNum
      filtered.push({
        id: `live-proj-curr-empty-${mNum}`,
        match_number: mNum,
        batting_team_id: liveState.battingTeamId,
        bowling_team_id: liveState.bowlingTeamId,
        batting_order: [],
        bowling_overs: [],
      });
    }

    return filtered;
  },

  getTeamPlayedMatchNumbers(teamId, currentMatchNumber, matchRecords) {
    const nums = new Set();
    (matchRecords || []).forEach((m) => {
      const mNum = Number(m.match_number);
      if (
        mNum < Number(currentMatchNumber) &&
        (m.batting_team_id === teamId || m.bowling_team_id === teamId)
      ) {
        nums.add(mNum);
      }
    });
    return [...nums].sort((a, b) => b - a);
  },

  getOpenerCooldownDetails(teamId, currentMatchNumber, matchRecords, teams = []) {
    const playedNums = this.getTeamPlayedMatchNumbers(teamId, currentMatchNumber, matchRecords);
    const lastTwoNums = playedNums.slice(0, 2);

    const map = new Map();
    lastTwoNums.forEach((mNum, idx) => {
      const batRec = (matchRecords || []).find(
        (m) => Number(m.match_number) === mNum && m.batting_team_id === teamId
      );
      if (!batRec) return;

      const oppName = this.getTeamName(teams, batRec.bowling_team_id);
      (batRec.batting_order || []).forEach((entry) => {
        if ((entry.position === 1 || entry.position === 2) && !map.has(entry.playerId)) {
          map.set(entry.playerId, {
            matchNumber: mNum,
            position: entry.position,
            opponentName: oppName,
            matchesServed: idx,
            totalCooldown: 2,
          });
        }
      });
    });
    return map;
  },

  getTwoOverCooldownDetails(teamId, currentMatchNumber, matchRecords, teams = []) {
    const playedNums = this.getTeamPlayedMatchNumbers(teamId, currentMatchNumber, matchRecords);
    const map = new Map();
    if (!playedNums.length) return map;

    const lastMatchNum = playedNums[0];
    const bowlRec = (matchRecords || []).find(
      (m) => Number(m.match_number) === lastMatchNum && m.bowling_team_id === teamId
    );
    if (!bowlRec) return map;

    const oppName = this.getTeamName(teams, bowlRec.batting_team_id);
    const oversByPlayer = {};
    (bowlRec.bowling_overs || []).forEach((o) => {
      if (!oversByPlayer[o.playerId]) oversByPlayer[o.playerId] = [];
      oversByPlayer[o.playerId].push(o.overNumber);
    });

    Object.entries(oversByPlayer).forEach(([pid, overs]) => {
      if (overs.length >= 2) {
        map.set(pid, {
          matchNumber: lastMatchNum,
          overs,
          opponentName: oppName,
        });
      }
    });
    return map;
  },

  evaluateNextBatters({
    roster,
    teamId,
    currentMatchNumber,
    matchRecords,
    currentBattingOrder,
    enforce34Pair = true,
    teams = [],
  }) {
    const nextPos = currentBattingOrder.length + 1;
    if (nextPos > 8) {
      return { nextPos, ruleNote: "All 8 batters have batted in this innings.", players: [] };
    }

    const battedPosMap = new Map();
    currentBattingOrder.forEach((b) => battedPosMap.set(b.playerId, b.position));

    const openerCooldown = this.getOpenerCooldownDetails(teamId, currentMatchNumber, matchRecords, teams);

    let requiredCategory = null;
    let pairedWithName = "";
    let ruleNote = "";

    if (nextPos === 1) {
      ruleNote = "Opener #1: Any Cat A or B player who did not open in their team's last 2 matches.";
    } else if (nextPos === 2) {
      const opener1 = roster.find((p) => p.id === currentBattingOrder[0].playerId);
      requiredCategory = opener1?.category === "A" ? "B" : "A";
      pairedWithName = opener1?.name || "Opener #1";
      ruleNote = `Opener #2: Must be Cat ${requiredCategory} (opposite of ${pairedWithName}) & not on opener cooldown.`;
    } else if (nextPos === 3) {
      ruleNote = "Position #3 (1 wicket down): Top-4 slot — openers from the team's last 2 matches cannot bat yet.";
    } else if (nextPos === 4) {
      if (enforce34Pair) {
        const bat3 = roster.find((p) => p.id === currentBattingOrder[2].playerId);
        requiredCategory = bat3?.category === "A" ? "B" : "A";
        pairedWithName = bat3?.name || "Batter #3";
        ruleNote = `Position #4 (2nd wicket): Must be Cat ${requiredCategory} (pairs with ${pairedWithName}); recent openers still locked out.`;
      } else {
        ruleNote = "Position #4: Top-4 slot — openers from the team's last 2 matches are locked out.";
      }
    } else {
      ruleNote = `Position #${nextPos} (2+ wickets down): Open order — all remaining players (including recent openers) are unlocked!`;
    }

    const players = roster.map((player) => {
      if (battedPosMap.has(player.id)) {
        const pos = battedPosMap.get(player.id);
        return {
          player,
          eligible: false,
          shortReason: `Batted at #${pos}`,
          detailExplanation: `Already came in to bat at position <strong>#${pos}</strong> in this innings.`,
        };
      }

      if (nextPos <= 4 && openerCooldown.has(player.id)) {
        const info = openerCooldown.get(player.id);
        const progressNote =
          info.matchesServed === 1
            ? `Cooldown progress: <strong>1 of 2 matches served</strong> (final cooldown match; unlocks for Top-4 next match even if he doesn't bat today).`
            : `Cooldown progress: <strong>0 of 2 matches served</strong> (this match counts as 1 match served even if no wickets fall).`;
        return {
          player,
          eligible: false,
          shortReason: `Opener cooldown (M${info.matchNumber} · ${info.matchesServed}/2 served)`,
          detailExplanation: `Opened at position <strong>#${info.position}</strong> in <strong>Match #${info.matchNumber} vs ${info.opponentName}</strong>. Openers cannot bat in #1–#4 for their team's next 2 matches (unlocks at #5 after 2 wickets fall). ${progressNote}`,
        };
      }

      if (requiredCategory && player.category !== requiredCategory) {
        return {
          player,
          eligible: false,
          shortReason: `Needs Cat ${requiredCategory}`,
          detailExplanation: `Position <strong>#${nextPos}</strong> must pair with <strong>${pairedWithName}</strong> (Cat ${player.category}), so a <strong>Category ${requiredCategory}</strong> batter is required next.`,
        };
      }

      return {
        player,
        eligible: true,
        shortReason: `Eligible for #${nextPos}`,
        detailExplanation: "",
      };
    });

    players.sort((a, b) => Number(b.eligible) - Number(a.eligible));
    return { nextPos, ruleNote, players };
  },

  evaluateNextBowlers({
    roster,
    teamId,
    currentMatchNumber,
    matchRecords,
    currentBowlingOvers,
    teams = [],
  }) {
    const nextOver = currentBowlingOvers.length + 1;
    if (nextOver > 8) {
      return { nextOver, ruleNote: "Innings complete (all 8 overs bowled).", players: [] };
    }

    const lastOver =
      currentBowlingOvers.length > 0 ? currentBowlingOvers[currentBowlingOvers.length - 1] : null;
    const lastOverBowlerId = lastOver?.playerId || null;

    const oversByPlayer = {};
    currentBowlingOvers.forEach((o) => {
      if (!oversByPlayer[o.playerId]) oversByPlayer[o.playerId] = [];
      oversByPlayer[o.playerId].push(o.overNumber);
    });

    const distinctBowlersUsed = Object.keys(oversByPlayer).length;
    const oversRemainingAfterThis = 8 - nextOver;

    let catATwoBowler = null;
    let catBTwoBowler = null;
    Object.entries(oversByPlayer).forEach(([pid, overs]) => {
      if (overs.length >= 2) {
        const p = roster.find((pl) => pl.id === pid);
        if (p?.category === "A") catATwoBowler = { name: p.name, overs };
        if (p?.category === "B") catBTwoBowler = { name: p.name, overs };
      }
    });

    const twoOverCooldown = this.getTwoOverCooldownDetails(teamId, currentMatchNumber, matchRecords, teams);

    const ruleNote = `Over ${nextOver}/8 · Bowlers Used: ${distinctBowlersUsed} (min 6, up to 8) · 2-Ov Slots: Cat A (${
      catATwoBowler ? "Used" : "Open"
    }), Cat B (${catBTwoBowler ? "Used" : "Open"})`;

    const players = roster.map((player) => {
      const playerOvers = oversByPlayer[player.id] || [];
      const bowled = playerOvers.length;

      if (player.id === lastOverBowlerId) {
        return {
          player,
          eligible: false,
          shortReason: `Bowled Over #${lastOver.overNumber}`,
          detailExplanation: `Bowled the previous over (<strong>Over #${lastOver.overNumber}</strong>). A bowler cannot bowl two consecutive overs.`,
        };
      }

      if (bowled >= 2) {
        return {
          player,
          eligible: false,
          shortReason: "Max 2 overs done",
          detailExplanation: `Already completed the maximum <strong>2 overs</strong> in this innings (Overs <strong>#${playerOvers.join(", #")}</strong>).`,
        };
      }

      if (bowled === 1) {
        if (twoOverCooldown.has(player.id)) {
          const info = twoOverCooldown.get(player.id);
          return {
            player,
            eligible: false,
            shortReason: `2-ov cooldown (Match #${info.matchNumber})`,
            detailExplanation: `Already bowled 1 over in this innings (Over #${playerOvers[0]}). Cannot bowl a 2nd over because he bowled <strong>2 overs (Overs #${info.overs.join(", #")})</strong> in his team's last match (<strong>Match #${info.matchNumber} vs ${info.opponentName}</strong>).`,
          };
        }

        if (player.category === "A" && catATwoBowler) {
          return {
            player,
            eligible: false,
            shortReason: "Cat A 2-ov slot taken",
            detailExplanation: `Already bowled 1 over (Over #${playerOvers[0]}). Category A's 2-over spell is already taken by <strong>${catATwoBowler.name}</strong> (Overs #${catATwoBowler.overs.join(", #")}). Two Category A bowlers cannot bowl 2 overs each.`,
          };
        }

        if (player.category === "B" && catBTwoBowler) {
          return {
            player,
            eligible: false,
            shortReason: "Cat B 2-ov slot taken",
            detailExplanation: `Already bowled 1 over (Over #${playerOvers[0]}). Category B's 2-over spell is already taken by <strong>${catBTwoBowler.name}</strong> (Overs #${catBTwoBowler.overs.join(", #")}). Two Category B bowlers cannot bowl 2 overs each.`,
          };
        }

        const newBowlersNeeded = Math.max(0, 6 - distinctBowlersUsed);
        if (oversRemainingAfterThis < newBowlersNeeded) {
          return {
            player,
            eligible: false,
            shortReason: "Need min 6 bowlers",
            detailExplanation: `Already bowled 1 over (Over #${playerOvers[0]}). Team has used <strong>${distinctBowlersUsed}</strong> bowler(s) and still needs <strong>${newBowlersNeeded}</strong> fresh bowler(s) to meet the minimum 6 bowlers requirement — must pick a new bowler for Over #${nextOver}.`,
          };
        }

        return {
          player,
          eligible: true,
          shortReason: `2nd over (Cat ${player.category} 2-ov slot)`,
          detailExplanation: "",
        };
      }

      // bowled === 0: Fresh bowler is always eligible (6th, 7th, or 8th bowler allowed!)
      return {
        player,
        eligible: true,
        shortReason: distinctBowlersUsed >= 6 ? `Eligible (Bowler #${distinctBowlersUsed + 1})` : "Eligible (1st over)",
        detailExplanation: "",
      };
    });

    players.sort((a, b) => Number(b.eligible) - Number(a.eligible));
    return { nextOver, ruleNote, players };
  },
};
