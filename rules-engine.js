/**
 * Pure Tournament Rules Engine (runs locally on every phone — 0 server compute!)
 */
window.TournamentRulesEngine = {
  getOpenerCooldownIds(teamId, currentMatchNumber, matchRecords) {
    const blocked = new Set();
    matchRecords
      .filter(
        (m) =>
          m.batting_team_id === teamId &&
          (m.match_number === currentMatchNumber - 1 || m.match_number === currentMatchNumber - 2)
      )
      .forEach((m) => {
        (m.batting_order || []).forEach((entry) => {
          if (entry.position === 1 || entry.position === 2) blocked.add(entry.playerId);
        });
      });
    return blocked;
  },

  getTwoOverCooldownIds(teamId, currentMatchNumber, matchRecords) {
    const counts = {};
    matchRecords
      .filter((m) => m.bowling_team_id === teamId && m.match_number === currentMatchNumber - 1)
      .forEach((m) => {
        (m.bowling_overs || []).forEach((o) => {
          counts[o.playerId] = (counts[o.playerId] || 0) + 1;
        });
      });
    const blocked = new Set();
    Object.entries(counts).forEach(([pid, cnt]) => {
      if (cnt >= 2) blocked.add(pid);
    });
    return blocked;
  },

  evaluateNextBatters({
    roster,
    teamId,
    currentMatchNumber,
    matchRecords,
    currentBattingOrder,
    enforce34Pair = true,
  }) {
    const nextPos = currentBattingOrder.length + 1;
    if (nextPos > 8) {
      return { nextPos, ruleNote: "All 8 batters have batted.", players: [] };
    }

    const alreadyBatted = new Set(currentBattingOrder.map((b) => b.playerId));
    const openerCooldown = this.getOpenerCooldownIds(teamId, currentMatchNumber, matchRecords);

    let requiredCategory = null;
    let ruleNote = "";

    if (nextPos === 1) {
      ruleNote = "Opener #1: Any Cat A or B player not on 2-match opener cooldown.";
    } else if (nextPos === 2) {
      const opener1 = roster.find((p) => p.id === currentBattingOrder[0].playerId);
      requiredCategory = opener1?.category === "A" ? "B" : "A";
      ruleNote = `Opener #2: Must be Cat ${requiredCategory} (pairs with Opener #1) & not on opener cooldown.`;
    } else if (nextPos === 3) {
      ruleNote = "Next Batter #3: Top-4 slot — recent openers (last 2 matches) are locked out.";
    } else if (nextPos === 4) {
      if (enforce34Pair) {
        const bat3 = roster.find((p) => p.id === currentBattingOrder[2].playerId);
        requiredCategory = bat3?.category === "A" ? "B" : "A";
        ruleNote = `Next Batter #4: Must be Cat ${requiredCategory} (pairs with #3); recent openers locked out.`;
      } else {
        ruleNote = "Next Batter #4: Top-4 slot — recent openers (last 2 matches) are locked out.";
      }
    } else {
      ruleNote = `Next Batter #${nextPos} (2+ wickets down): Open order — recent openers are now unlocked!`;
    }

    const players = roster.map((player) => {
      if (alreadyBatted.has(player.id)) {
        return { player, eligible: false, reason: "Already batted" };
      }
      if (nextPos <= 4 && openerCooldown.has(player.id)) {
        return { player, eligible: false, reason: "Opener cooldown (opened in last 2 matches)" };
      }
      if (requiredCategory && player.category !== requiredCategory) {
        return { player, eligible: false, reason: `Needs Cat ${requiredCategory} pairing` };
      }
      return { player, eligible: true, reason: "Eligible to bat next" };
    });

    players.sort((a, b) => Number(b.eligible) - Number(a.eligible));
    return { nextPos, ruleNote, players };
  },

  evaluateNextBowlers({ roster, teamId, currentMatchNumber, matchRecords, currentBowlingOvers }) {
    const nextOver = currentBowlingOvers.length + 1;
    if (nextOver > 8) {
      return { nextOver, ruleNote: "Innings complete (8 overs bowled).", players: [] };
    }

    const lastOverBowlerId =
      currentBowlingOvers.length > 0
        ? currentBowlingOvers[currentBowlingOvers.length - 1].playerId
        : null;

    const overCounts = {};
    currentBowlingOvers.forEach((o) => {
      overCounts[o.playerId] = (overCounts[o.playerId] || 0) + 1;
    });

    const distinctBowlersUsed = Object.keys(overCounts).length;
    const oversRemainingAfterThis = 8 - nextOver;

    let catATwoDone = false;
    let catBTwoDone = false;
    Object.entries(overCounts).forEach(([pid, cnt]) => {
      if (cnt >= 2) {
        const p = roster.find((pl) => pl.id === pid);
        if (p?.category === "A") catATwoDone = true;
        if (p?.category === "B") catBTwoDone = true;
      }
    });

    const twoOverCooldown = this.getTwoOverCooldownIds(teamId, currentMatchNumber, matchRecords);

    const ruleNote = `Over ${nextOver}/8 · Bowlers: ${distinctBowlersUsed}/6 · 2-Ov Quotas: Cat A (${
      catATwoDone ? "Done" : "Open"
    }), Cat B (${catBTwoDone ? "Done" : "Open"})`;

    const players = roster.map((player) => {
      const bowled = overCounts[player.id] || 0;

      if (player.id === lastOverBowlerId) {
        return { player, eligible: false, reason: "Bowled previous over" };
      }
      if (bowled >= 2) {
        return { player, eligible: false, reason: "Completed max 2 overs" };
      }

      if (bowled === 1) {
        if (twoOverCooldown.has(player.id)) {
          return { player, eligible: false, reason: "2-over cooldown (bowled 2 overs last match)" };
        }
        if (player.category === "A" && catATwoDone) {
          return { player, eligible: false, reason: "Cat A 2-over quota filled" };
        }
        if (player.category === "B" && catBTwoDone) {
          return { player, eligible: false, reason: "Cat B 2-over quota filled" };
        }
        const newBowlersNeeded = Math.max(0, 6 - distinctBowlersUsed);
        if (oversRemainingAfterThis < newBowlersNeeded) {
          return { player, eligible: false, reason: "Must pick new bowler to reach 6 bowlers" };
        }
        return { player, eligible: true, reason: `Eligible for 2nd over (Cat ${player.category} 2-ov slot)` };
      }

      if (distinctBowlersUsed >= 6) {
        return { player, eligible: false, reason: "6 distinct bowlers already used" };
      }
      const neededTwoOverSpells = (catATwoDone ? 0 : 1) + (catBTwoDone ? 0 : 1);
      if (distinctBowlersUsed === 5 && oversRemainingAfterThis < neededTwoOverSpells) {
        return { player, eligible: false, reason: "Overs reserved for mandatory 2-over spells" };
      }

      return { player, eligible: true, reason: "Eligible (1st over)" };
    });

    players.sort((a, b) => Number(b.eligible) - Number(a.eligible));
    return { nextOver, ruleNote, players };
  },
};
