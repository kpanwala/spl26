/**
 * SPL26 Tournament Rules Engine
 * - Cooldowns are calculated based on the LAST MATCH(ES) THE RESPECTIVE TEAM/PLAYER PLAYED
 *   (not global match_number - 1), so sitting out a match does not prematurely clear cooldowns.
 * - Batting:
 *    1) Openers (#1 & #2): Must be 1 Cat A + 1 Cat B.
 *    2) Opener Cooldown: Anyone who opened (#1 or #2) in their team's last 2 matches CANNOT bat in #1-#4
 *       (must wait until 2 wickets fall, i.e., #5-#8).
 *    3) #3 & #4: Optional Cat A + Cat B pairing (toggleable, enabled by default).
 * - Bowling:
 *    1) Minimum 6 distinct bowlers across 8 overs.
 *    2) Exactly 1 Cat A bowler bowls 2 overs + 1 Cat B bowler bowls 2 overs (never two from the same category)
 *       + remaining 4 bowlers bowl 1 over each.
 *    3) No consecutive overs.
 *    4) 2-Over Cooldown: Anyone who bowled 2 overs in their team's LAST played match CANNOT bowl 2 overs
 *       in this match (max 1 over).
 */

window.TournamentRulesEngine = {
  getNextMatchNumber(matchRecords) {
    if (!matchRecords || !matchRecords.length) return 1;
    const maxNum = Math.max(...matchRecords.map((m) => Number(m.match_number) || 0));
    return Math.min(12, maxNum + 1);
  },

  getTeamName(teams, teamId) {
    return (teams || []).find((t) => t.id === teamId)?.name || teamId;
  },

  /**
   * Returns Map<playerId, { matchNumber, position, opponentName }>
   * for players who opened (#1 or #2) in this team's LAST 2 played matches before currentMatchNumber.
   */
  getOpenerCooldownDetails(teamId, currentMatchNumber, matchRecords, teams = []) {
    const teamBatMatches = (matchRecords || [])
      .filter((m) => m.batting_team_id === teamId && Number(m.match_number) < Number(currentMatchNumber))
      .sort((a, b) => Number(b.match_number) - Number(a.match_number));

    // Take the last 2 distinct matches this team batted in
    const lastTwo = [];
    const seenMatches = new Set();
    for (const m of teamBatMatches) {
      if (!seenMatches.has(m.match_number)) {
        seenMatches.add(m.match_number);
        lastTwo.push(m);
      }
      if (lastTwo.length >= 2) break;
    }

    const map = new Map();
    lastTwo.forEach((m) => {
      const oppName = this.getTeamName(teams, m.bowling_team_id);
      (m.batting_order || []).forEach((entry) => {
        if ((entry.position === 1 || entry.position === 2) && !map.has(entry.playerId)) {
          map.set(entry.playerId, {
            matchNumber: m.match_number,
            position: entry.position,
            opponentName: oppName,
          });
        }
      });
    });
    return map;
  },

  /**
   * Returns Map<playerId, { matchNumber, overs: number[], opponentName }>
   * for players who bowled 2 overs in this team's MOST RECENT played match before currentMatchNumber.
   */
  getTwoOverCooldownDetails(teamId, currentMatchNumber, matchRecords, teams = []) {
    const teamBowlMatches = (matchRecords || [])
      .filter((m) => m.bowling_team_id === teamId && Number(m.match_number) < Number(currentMatchNumber))
      .sort((a, b) => Number(b.match_number) - Number(a.match_number));

    const map = new Map();
    if (!teamBowlMatches.length) return map;

    const lastMatch = teamBowlMatches[0];
    const oppName = this.getTeamName(teams, lastMatch.batting_team_id);

    const oversByPlayer = {};
    (lastMatch.bowling_overs || []).forEach((o) => {
      if (!oversByPlayer[o.playerId]) oversByPlayer[o.playerId] = [];
      oversByPlayer[o.playerId].push(o.overNumber);
    });

    Object.entries(oversByPlayer).forEach(([pid, overs]) => {
      if (overs.length >= 2) {
        map.set(pid, {
          matchNumber: lastMatch.match_number,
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
        return {
          player,
          eligible: false,
          shortReason: `Opener cooldown (Match #${info.matchNumber})`,
          detailExplanation: `Opened at position <strong>#${info.position}</strong> in <strong>Match #${info.matchNumber} vs ${info.opponentName}</strong>. Openers cannot bat in positions #1–#4 for their team's next 2 matches (unlocks at position #5 after 2 wickets fall).`,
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

    const ruleNote = `Over ${nextOver}/8 · Bowlers Used: ${distinctBowlersUsed}/6 · 2-Over Quotas: Cat A (${
      catATwoBowler ? "Done" : "Open"
    }), Cat B (${catBTwoBowler ? "Done" : "Open"})`;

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
            shortReason: "Cat A 2-ov quota full",
            detailExplanation: `Already bowled 1 over (Over #${playerOvers[0]}). Category A's 2-over spell is already taken by <strong>${catATwoBowler.name}</strong> (Overs #${catATwoBowler.overs.join(", #")}). Two Category A bowlers cannot bowl 2 overs each.`,
          };
        }

        if (player.category === "B" && catBTwoBowler) {
          return {
            player,
            eligible: false,
            shortReason: "Cat B 2-ov quota full",
            detailExplanation: `Already bowled 1 over (Over #${playerOvers[0]}). Category B's 2-over spell is already taken by <strong>${catBTwoBowler.name}</strong> (Overs #${catBTwoBowler.overs.join(", #")}). Two Category B bowlers cannot bowl 2 overs each.`,
          };
        }

        const newBowlersNeeded = Math.max(0, 6 - distinctBowlersUsed);
        if (oversRemainingAfterThis < newBowlersNeeded) {
          return {
            player,
            eligible: false,
            shortReason: "Need 6 distinct bowlers",
            detailExplanation: `Already bowled 1 over (Over #${playerOvers[0]}). Team has only used <strong>${distinctBowlersUsed}/6</strong> mandatory bowlers with <strong>${oversRemainingAfterThis}</strong> over(s) left after this — must pick a fresh bowler to reach 6 bowlers.`,
          };
        }

        return {
          player,
          eligible: true,
          shortReason: `2nd over (Cat ${player.category} 2-ov slot)`,
          detailExplanation: "",
        };
      }

      // bowled === 0
      if (distinctBowlersUsed >= 6) {
        return {
          player,
          eligible: false,
          shortReason: "6 bowlers already used",
          detailExplanation: `Team has already used <strong>6 distinct bowlers</strong>. Remaining over(s) must go to complete the mandatory 2-over spells (1 Cat A + 1 Cat B).`,
        };
      }

      const neededTwoOverSpells = (catATwoBowler ? 0 : 1) + (catBTwoBowler ? 0 : 1);
      if (distinctBowlersUsed === 5 && oversRemainingAfterThis < neededTwoOverSpells) {
        return {
          player,
          eligible: false,
          shortReason: "Reserved for 2-ov spells",
          detailExplanation: `Team has 5 bowlers used and still needs <strong>${neededTwoOverSpells}</strong> mandatory 2-over spell(s) (1 Cat A + 1 Cat B) in the remaining overs.`,
        };
      }

      return {
        player,
        eligible: true,
        shortReason: "Eligible (1st over)",
        detailExplanation: "",
      };
    });

    players.sort((a, b) => Number(b.eligible) - Number(a.eligible));
    return { nextOver, ruleNote, players };
  },
};
