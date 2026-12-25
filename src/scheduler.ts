/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Player, Round, CourtMatch, Schedule, PlayerStats, SchedulerMetrics, CourtConfig, Gender } from './types';

/**
 * Checks whether a match configuration is strictly all-male vs all-female.
 * Team 1: (p1, p2)
 * Team 2: (p3, p4)
 * Returns true ONLY if Team 1 is 2 males and Team 2 is 2 females, OR Team 1 is 2 females and Team 2 is 2 males.
 */
export function isAllMaleVsAllFemale(
  p1: number,
  p2: number,
  p3: number,
  p4: number,
  genderMap: Map<number, Gender>
): boolean {
  const g1 = genderMap.get(p1) || 'M';
  const g2 = genderMap.get(p2) || 'M';
  const g3 = genderMap.get(p3) || 'M';
  const g4 = genderMap.get(p4) || 'M';

  const team1AllM = g1 === 'M' && g2 === 'M';
  const team1AllF = g1 === 'F' && g2 === 'F';
  const team2AllM = g3 === 'M' && g4 === 'M';
  const team2AllF = g3 === 'F' && g4 === 'F';

  return (team1AllM && team2AllF) || (team1AllF && team2AllM);
}

/**
 * Resolves the effective number of courts in use for a given player count and optional requested court count.
 */
export function resolveNumCourts(numPlayers: number, requestedCourts?: number): number {
  const maxFeasible = Math.max(1, Math.floor(numPlayers / 4));
  if (typeof requestedCourts === 'number' && !Number.isNaN(requestedCourts)) {
    return Math.max(1, Math.min(Math.floor(requestedCourts), maxFeasible));
  }
  return Math.min(4, maxFeasible);
}

/**
 * Computes metrics and stats for a given schedule to verify its validity and quality.
 */
export function analyzeSchedule(
  schedule: Schedule,
  numPlayers: number,
  playerRoster: Player[],
  requestedCourts?: number
): { stats: PlayerStats[]; metrics: SchedulerMetrics } {
  const statsMap = new Map<number, PlayerStats>();
  const genderMap = new Map<number, Gender>();

  // Dynamically find the maximum player ID and maximum court ID mentioned in the schedule
  let maxPlayerId = numPlayers;
  let maxScheduledCourtId = 0;
  if (schedule && schedule.rounds) {
    schedule.rounds.forEach(round => {
      if (round.byes) {
        round.byes.forEach(pid => {
          if (pid > maxPlayerId) maxPlayerId = pid;
        });
      }
      if (round.matches) {
        round.matches.forEach(match => {
          if (match.courtId > maxScheduledCourtId) maxScheduledCourtId = match.courtId;
          if (match.p1 > maxPlayerId) maxPlayerId = match.p1;
          if (match.p2 > maxPlayerId) maxPlayerId = match.p2;
          if (match.p3 > maxPlayerId) maxPlayerId = match.p3;
          if (match.p4 > maxPlayerId) maxPlayerId = match.p4;
        });
      }
    });
  }

  const effectiveCourts =
    typeof requestedCourts === 'number'
      ? resolveNumCourts(numPlayers, requestedCourts)
      : maxScheduledCourtId > 0
      ? maxScheduledCourtId
      : resolveNumCourts(numPlayers);

  // Initialize stats for each player up to maxPlayerId
  for (let i = 1; i <= maxPlayerId; i++) {
    const p = playerRoster.find(item => item.id === i) || { id: i, name: `Player ${i}`, gender: i % 2 === 0 ? 'F' : 'M' };
    const pGender: Gender = p.gender || (i % 2 === 0 ? 'F' : 'M');
    genderMap.set(i, pGender);
    const initialDist: { [courtId: number]: number } = {};
    for (let c = 1; c <= Math.max(effectiveCourts, maxScheduledCourtId); c++) {
      initialDist[c] = 0;
    }
    statsMap.set(i, {
      playerId: i,
      playerName: p.name,
      gender: pGender,
      gamesPlayed: 0,
      byesCount: 0,
      consecutiveByes: false,
      courtDistribution: initialDist,
      farSideGames: 0,
      nearSideGames: 0,
      partners: [],
      history: [],
    });
  }

  // Populate stats based on schedule rounds
  if (schedule && schedule.rounds) {
    schedule.rounds.forEach(round => {
      // Record byes
      if (round.byes) {
        round.byes.forEach(pid => {
          const pStat = statsMap.get(pid);
          if (pStat) {
            pStat.byesCount++;
            pStat.history.push({
              roundNumber: round.roundNumber,
              courtId: null,
              position: 'BYE',
            });
          }
        });
      }

      // Record matches
      if (round.matches) {
        round.matches.forEach(match => {
          const { courtId, p1, p2, p3, p4 } = match;

          // P1 & P2 are partners on Far Side
          const s1 = statsMap.get(p1);
          if (s1) {
            s1.gamesPlayed++;
            s1.farSideGames++;
            s1.courtDistribution[courtId] = (s1.courtDistribution[courtId] || 0) + 1;
            s1.partners.push(p2);
            s1.history.push({ roundNumber: round.roundNumber, courtId, position: 'P1' });
          }

          const s2 = statsMap.get(p2);
          if (s2) {
            s2.gamesPlayed++;
            s2.farSideGames++;
            s2.courtDistribution[courtId] = (s2.courtDistribution[courtId] || 0) + 1;
            s2.partners.push(p1);
            s2.history.push({ roundNumber: round.roundNumber, courtId, position: 'P2' });
          }

          // P3 & P4 are partners on Near Side
          const s3 = statsMap.get(p3);
          if (s3) {
            s3.gamesPlayed++;
            s3.nearSideGames++;
            s3.courtDistribution[courtId] = (s3.courtDistribution[courtId] || 0) + 1;
            s3.partners.push(p4);
            s3.history.push({ roundNumber: round.roundNumber, courtId, position: 'P3' });
          }

          const s4 = statsMap.get(p4);
          if (s4) {
            s4.gamesPlayed++;
            s4.nearSideGames++;
            s4.courtDistribution[courtId] = (s4.courtDistribution[courtId] || 0) + 1;
            s4.partners.push(p3);
            s4.history.push({ roundNumber: round.roundNumber, courtId, position: 'P4' });
          }
        });
      }
    });
  }

  const stats = Array.from(statsMap.values()).sort((a, b) => a.playerId - b.playerId);

  // Calculate high-level validation metrics
  let hasConsecutiveByes = false;
  let minGamesPlayed = Infinity;
  let maxGamesPlayed = -Infinity;

  stats.forEach(stat => {
    // Check consecutive byes
    let lastWasBye = false;
    for (const h of stat.history) {
      if (h.position === 'BYE') {
        if (lastWasBye) {
          hasConsecutiveByes = true;
          stat.consecutiveByes = true;
        }
        lastWasBye = true;
      } else {
        lastWasBye = false;
      }
    }

    if (stat.gamesPlayed < minGamesPlayed) minGamesPlayed = stat.gamesPlayed;
    if (stat.gamesPlayed > maxGamesPlayed) maxGamesPlayed = stat.gamesPlayed;
  });

  // Calculate partnership duplicates (Max = 1)
  const partnershipFreq = new Map<string, number>();
  stats.forEach(stat => {
    stat.partners.forEach(partnerId => {
      const key = stat.playerId < partnerId
        ? `${stat.playerId}-${partnerId}`
        : `${partnerId}-${stat.playerId}`;
      partnershipFreq.set(key, (partnershipFreq.get(key) || 0) + 1);
    });
  });

  let maxPartnershipOccurrences = 0;
  partnershipFreq.forEach(count => {
    // Divided by 2 since both players record the pairing
    const actualCount = count / 2;
    if (actualCount > maxPartnershipOccurrences) {
      maxPartnershipOccurrences = actualCount;
    }
  });

  // Calculate duplicate foursomes
  const foursomeFreq = new Map<string, number>();
  let allMaleVsAllFemaleCount = 0;

  if (schedule && schedule.rounds) {
    schedule.rounds.forEach(round => {
      if (round.matches) {
        round.matches.forEach(match => {
          const sortedIds = [match.p1, match.p2, match.p3, match.p4].sort((a, b) => a - b);
          const key = sortedIds.join(',');
          foursomeFreq.set(key, (foursomeFreq.get(key) || 0) + 1);

          if (isAllMaleVsAllFemale(match.p1, match.p2, match.p3, match.p4, genderMap)) {
            allMaleVsAllFemaleCount++;
          }
        });
      }
    });
  }

  let duplicateFoursomesCount = 0;
  foursomeFreq.forEach(count => {
    if (count > 1) {
      duplicateFoursomesCount += (count - 1);
    }
  });

  // Camera balance (Priority 2: equal number of games facing camera / far side)
  const activeStats = stats.slice(0, Math.max(1, numPlayers));
  let totalFarSide = 0;
  let minFarSideGames = Infinity;
  let maxFarSideGames = -Infinity;

  activeStats.forEach(stat => {
    totalFarSide += stat.farSideGames;
    if (stat.farSideGames < minFarSideGames) minFarSideGames = stat.farSideGames;
    if (stat.farSideGames > maxFarSideGames) maxFarSideGames = stat.farSideGames;
  });

  if (minFarSideGames === Infinity) minFarSideGames = 0;
  if (maxFarSideGames === -Infinity) maxFarSideGames = 0;
  const maxCameraSpread = Math.max(0, maxFarSideGames - minFarSideGames);

  const lowFarBand = Math.floor(totalFarSide / Math.max(1, activeStats.length));
  const highFarBand = Math.ceil(totalFarSide / Math.max(1, activeStats.length));
  let cameraBandViolations = 0;
  activeStats.forEach(stat => {
    if (stat.farSideGames < lowFarBand || stat.farSideGames > highFarBand) {
      cameraBandViolations++;
    }
  });

  const cameraBalanceDetails = stats.map(stat => {
    const ratio = stat.gamesPlayed > 0 ? stat.farSideGames / stat.gamesPlayed : 0.5;
    return { playerId: stat.playerId, ratio };
  });

  // Court distribution parity (Priority 3: equal number of games on each court)
  const numCourts = Math.max(1, effectiveCourts);

  let maxCourtSpread = 0;
  let courtBandViolations = 0;

  const courtParityDetails = stats.map(stat => {
    const counts: number[] = [];
    let minC = Infinity;
    let maxC = -Infinity;
    const lowC = Math.floor(stat.gamesPlayed / numCourts);
    const highC = Math.ceil(stat.gamesPlayed / numCourts);

    for (let c = 1; c <= numCourts; c++) {
      const val = stat.courtDistribution[c] || 0;
      counts.push(val);
      if (val < minC) minC = val;
      if (val > maxC) maxC = val;
      if (stat.playerId <= numPlayers && (val < lowC || val > highC)) {
        courtBandViolations++;
      }
    }

    const spread = Math.max(0, maxC - minC);
    if (stat.playerId <= numPlayers && spread > maxCourtSpread) {
      maxCourtSpread = spread;
    }

    const mean = stat.gamesPlayed / numCourts;
    const variance = counts.reduce((acc, val) => acc + Math.pow(val - mean, 2), 0) / numCourts;
    return { playerId: stat.playerId, variance, spread };
  });

  return {
    stats,
    metrics: {
      hasConsecutiveByes,
      maxPartnershipOccurrences,
      duplicateFoursomesCount,
      minGamesPlayed,
      maxGamesPlayed,
      allMaleVsAllFemaleCount,
      cameraBalanceDetails,
      minFarSideGames,
      maxFarSideGames,
      maxCameraSpread,
      cameraBandViolations,
      courtParityDetails,
      maxCourtSpread,
      courtBandViolations,
    },
  };
}

/**
 * Calculates the minimum number of rounds required so that all players get at least TARGET_GAMES
 * without violating constraints under the given player size.
 */
export function calculateRequiredRounds(
  numPlayers: number,
  targetGames: number,
  requestedCourts?: number
): number {
  const numCourts = resolveNumCourts(numPlayers, requestedCourts);
  const activePerRound = numCourts * 4;
  if (activePerRound === 0) return targetGames;
  if (numPlayers <= activePerRound) {
    return targetGames; // All active players play every round, 0 byes
  }
  const minRounds = Math.ceil((numPlayers * targetGames) / activePerRound);
  return minRounds;
}

/**
 * Helper: generates all permutations of [1..n] (n <= 4, so at most 24 permutations).
 */
function getCourtPermutations(n: number): number[][] {
  const result: number[][] = [];
  const items = Array.from({ length: n }, (_, i) => i + 1);
  function permute(arr: number[], start: number) {
    if (start === arr.length) {
      result.push([...arr]);
      return;
    }
    for (let i = start; i < arr.length; i++) {
      [arr[start], arr[i]] = [arr[i], arr[start]];
      permute(arr, start + 1);
      [arr[start], arr[i]] = [arr[i], arr[start]];
    }
  }
  permute(items, 0);
  return result;
}

/**
 * Priority #2 Optimizer: Equal number of games facing camera (Far Side: P1/P2).
 * Swapping Team 1 (p1, p2) <-> Team 2 (p3, p4) on any match preserves partnerships (Priority #1),
 * court assignments (Priority #3), and gender matchups (Priority #4).
 * Uses 1-match flips, 2-match simultaneous flips, and perturbed restarts to reach the theoretical optimum.
 */
function optimizeCameraFacingSides(schedule: Schedule, numPlayers: number): void {
  const matches: CourtMatch[] = [];
  for (const round of schedule.rounds) {
    for (const m of round.matches) {
      matches.push(m);
    }
  }
  if (matches.length === 0) return;

  const playCounts = new Int32Array(numPlayers + 1);
  const totalFarSlots = matches.length * 2;
  for (const m of matches) {
    playCounts[m.p1]++;
    playCounts[m.p2]++;
    playCounts[m.p3]++;
    playCounts[m.p4]++;
  }

  const lowFar = Math.floor(totalFarSlots / numPlayers);
  const highFar = Math.ceil(totalFarSlots / numPlayers);
  const meanFar = totalFarSlots / numPlayers;

  function playerCameraCost(p: number, far: number): number {
    const games = playCounts[p];
    let bandExcess = 0;
    if (far < lowFar) bandExcess = lowFar - far;
    else if (far > highFar) bandExcess = far - highFar;

    const near = games - far;
    const personalExcess = Math.max(0, Math.abs(far - near) - (games % 2));
    const ratioDev = far - games / 2;
    const meanDev = far - meanFar;

    return (
      bandExcess * bandExcess * 10000 +
      personalExcess * personalExcess * 1000 +
      ratioDev * ratioDev * 25 +
      meanDev * meanDev * 10
    );
  }

  // Track original team pairs for each match so we can test orientation bits cleanly
  const teamA: [number, number][] = matches.map(m => [m.p1, m.p2]);
  const teamB: [number, number][] = matches.map(m => [m.p3, m.p4]);

  const numMatches = matches.length;
  let bestFlips = new Uint8Array(numMatches);
  let bestCost = Infinity;

  const farCounts = new Int32Array(numPlayers + 1);
  const flips = new Uint8Array(numMatches);

  function computeTotalCost(): number {
    let cost = 0;
    for (let p = 1; p <= numPlayers; p++) {
      cost += playerCameraCost(p, farCounts[p]);
    }
    return cost;
  }

  function getFarPair(idx: number): [number, number] {
    return flips[idx] === 0 ? teamA[idx] : teamB[idx];
  }

  function getNearPair(idx: number): [number, number] {
    return flips[idx] === 0 ? teamB[idx] : teamA[idx];
  }

  function flipDelta(idx: number): number {
    const [f1, f2] = getFarPair(idx);
    const [n1, n2] = getNearPair(idx);
    const before =
      playerCameraCost(f1, farCounts[f1]) +
      playerCameraCost(f2, farCounts[f2]) +
      playerCameraCost(n1, farCounts[n1]) +
      playerCameraCost(n2, farCounts[n2]);
    const after =
      playerCameraCost(f1, farCounts[f1] - 1) +
      playerCameraCost(f2, farCounts[f2] - 1) +
      playerCameraCost(n1, farCounts[n1] + 1) +
      playerCameraCost(n2, farCounts[n2] + 1);
    return after - before;
  }

  function applyFlip(idx: number): void {
    const [f1, f2] = getFarPair(idx);
    const [n1, n2] = getNearPair(idx);
    farCounts[f1]--;
    farCounts[f2]--;
    farCounts[n1]++;
    farCounts[n2]++;
    flips[idx] ^= 1;
  }

  function isZeroBandAndPersonal(): boolean {
    for (let p = 1; p <= numPlayers; p++) {
      const far = farCounts[p];
      if (far < lowFar || far > highFar) return false;
      const games = playCounts[p];
      if (Math.abs(far - (games - far)) > (games % 2)) return false;
    }
    return true;
  }

  const maxRestarts = 6;
  for (let restart = 0; restart < maxRestarts; restart++) {
    farCounts.fill(0);

    if (restart === 0) {
      // Greedy initialization
      for (let i = 0; i < numMatches; i++) {
        const [a1, a2] = teamA[i];
        const [b1, b2] = teamB[i];
        const scoreA =
          playerCameraCost(a1, farCounts[a1] + 1) +
          playerCameraCost(a2, farCounts[a2] + 1) +
          playerCameraCost(b1, farCounts[b1]) +
          playerCameraCost(b2, farCounts[b2]);
        const scoreB =
          playerCameraCost(a1, farCounts[a1]) +
          playerCameraCost(a2, farCounts[a2]) +
          playerCameraCost(b1, farCounts[b1] + 1) +
          playerCameraCost(b2, farCounts[b2] + 1);
        if (scoreB < scoreA) {
          flips[i] = 1;
          farCounts[b1]++;
          farCounts[b2]++;
        } else {
          flips[i] = 0;
          farCounts[a1]++;
          farCounts[a2]++;
        }
      }
    } else if (restart <= 3) {
      // Perturb best known solution by flipping 2-3 random matches
      flips.set(bestFlips);
      for (let i = 0; i < numMatches; i++) {
        const [f1, f2] = getFarPair(i);
        farCounts[f1]++;
        farCounts[f2]++;
      }
      const kicks = 2 + (restart % 2);
      for (let k = 0; k < kicks; k++) {
        applyFlip(Math.floor(Math.random() * numMatches));
      }
    } else {
      // Fresh random orientation
      for (let i = 0; i < numMatches; i++) {
        flips[i] = Math.random() < 0.5 ? 0 : 1;
        const [f1, f2] = getFarPair(i);
        farCounts[f1]++;
        farCounts[f2]++;
      }
    }

    let currentCost = computeTotalCost();

    // Local search: 1-opt + 2-opt flips
    let improved = true;
    while (improved) {
      improved = false;

      // 1-match steepest descent
      while (true) {
        let bestIdx = -1;
        let bestDelta = -1e-9;
        for (let i = 0; i < numMatches; i++) {
          const d = flipDelta(i);
          if (d < bestDelta) {
            bestDelta = d;
            bestIdx = i;
          }
        }
        if (bestIdx !== -1) {
          applyFlip(bestIdx);
          currentCost += bestDelta;
          improved = true;
        } else {
          break;
        }
      }

      if (isZeroBandAndPersonal()) {
        break;
      }

      // 2-match simultaneous flip search
      let foundPair = false;
      for (let i = 0; i < numMatches && !foundPair; i++) {
        const d1 = flipDelta(i);
        applyFlip(i);
        for (let j = i + 1; j < numMatches; j++) {
          const d2 = flipDelta(j);
          if (d1 + d2 < -1e-9) {
            applyFlip(j);
            currentCost += d1 + d2;
            improved = true;
            foundPair = true;
            break;
          }
        }
        if (!foundPair) {
          applyFlip(i); // revert i
        }
      }
    }

    if (currentCost < bestCost - 1e-9) {
      bestCost = currentCost;
      bestFlips = new Uint8Array(flips);
    }

    if (isZeroBandAndPersonal() && bestCost <= currentCost + 1e-9) {
      // Reached theoretical optimum for Priority 2
      break;
    }
  }

  // Apply best flips to the schedule
  for (let i = 0; i < numMatches; i++) {
    if (bestFlips[i] === 1) {
      const m = matches[i];
      const [a1, a2] = teamA[i];
      const [b1, b2] = teamB[i];
      m.p1 = b1;
      m.p2 = b2;
      m.p3 = a1;
      m.p4 = a2;
    }
  }
}

/**
 * Priority #3 Optimizer: Equal number of games on each court.
 * Permuting courtId assignments within each round preserves Priority #1 (partnerships),
 * Priority #2 (camera-facing sides), and Priority #4 (gender matchups).
 * Uses exact per-round permutation coordinate descent with randomized restarts.
 */
function optimizeCourtAssignments(schedule: Schedule, numPlayers: number, numCourts: number): void {
  const numRounds = schedule.rounds.length;
  if (numRounds === 0 || numCourts <= 1) return;

  const perms = getCourtPermutations(numCourts);
  const stride = numCourts + 1;
  const playCounts = new Int32Array(numPlayers + 1);
  for (const round of schedule.rounds) {
    for (const m of round.matches) {
      playCounts[m.p1]++;
      playCounts[m.p2]++;
      playCounts[m.p3]++;
      playCounts[m.p4]++;
    }
  }

  const cLow = new Int32Array(numPlayers + 1);
  const cHigh = new Int32Array(numPlayers + 1);
  const cMean = new Float64Array(numPlayers + 1);
  const idealSpread = new Int32Array(numPlayers + 1);
  for (let p = 1; p <= numPlayers; p++) {
    cLow[p] = Math.floor(playCounts[p] / numCourts);
    cHigh[p] = Math.ceil(playCounts[p] / numCourts);
    cMean[p] = playCounts[p] / numCourts;
    idealSpread[p] = playCounts[p] % numCourts === 0 ? 0 : 1;
  }

  // Flat courtCounts array: index = p * stride + c
  const courtCounts = new Int32Array((numPlayers + 1) * stride);

  function playerCourtCost(p: number): number {
    const base = p * stride;
    const low = cLow[p];
    const high = cHigh[p];
    const mean = cMean[p];
    let bandViol = 0;
    let variance = 0;
    let minC = 999;
    let maxC = -1;

    for (let c = 1; c <= numCourts; c++) {
      const v = courtCounts[base + c];
      if (v < minC) minC = v;
      if (v > maxC) maxC = v;
      if (v < low) bandViol += (low - v) * (low - v);
      else if (v > high) bandViol += (v - high) * (v - high);
      const d = v - mean;
      variance += d * d;
    }

    const excessSpread = Math.max(0, (maxC - minC) - idealSpread[p]);
    return bandViol * 10000 + excessSpread * 2000 + variance * 10;
  }

  function totalCourtCost(): number {
    let cost = 0;
    for (let p = 1; p <= numPlayers; p++) {
      cost += playerCourtCost(p);
    }
    return cost;
  }

  function isZeroCourtBandViolation(): boolean {
    for (let p = 1; p <= numPlayers; p++) {
      const base = p * stride;
      const low = cLow[p];
      const high = cHigh[p];
      for (let c = 1; c <= numCourts; c++) {
        const v = courtCounts[base + c];
        if (v < low || v > high) return false;
      }
    }
    return true;
  }

  // Precompute all pairs of courts (cA, cB) for fast 2-round swap moves
  const courtPairs: [number, number][] = [];
  for (let a = 0; a < numCourts; a++) {
    for (let b = a + 1; b < numCourts; b++) {
      courtPairs.push([a, b]);
    }
  }

  // Work directly with per-round court assignment arrays: assignment[r][mIdx] = courtId (1..numCourts)
  const assignment: number[][] = schedule.rounds.map(r => r.matches.map((_, idx) => idx + 1));
  let bestAssignment: number[][] = assignment.map(row => [...row]);
  let bestCost = Infinity;

  function adjustMatchCourt(m: CourtMatch, cid: number, delta: number): void {
    courtCounts[m.p1 * stride + cid] += delta;
    courtCounts[m.p2 * stride + cid] += delta;
    courtCounts[m.p3 * stride + cid] += delta;
    courtCounts[m.p4 * stride + cid] += delta;
  }

  function adjustRoundAssignment(roundIdx: number, delta: number): void {
    const matches = schedule.rounds[roundIdx].matches;
    const row = assignment[roundIdx];
    for (let mIdx = 0; mIdx < matches.length; mIdx++) {
      adjustMatchCourt(matches[mIdx], row[mIdx], delta);
    }
  }

  function swapTwoMatchesInRound(roundIdx: number, m1: number, m2: number): void {
    const matches = schedule.rounds[roundIdx].matches;
    const row = assignment[roundIdx];
    const c1 = row[m1];
    const c2 = row[m2];
    adjustMatchCourt(matches[m1], c1, -1);
    adjustMatchCourt(matches[m2], c2, -1);
    row[m1] = c2;
    row[m2] = c1;
    adjustMatchCourt(matches[m1], c2, 1);
    adjustMatchCourt(matches[m2], c1, 1);
  }

  function roundActiveCost(roundIdx: number): number {
    const matches = schedule.rounds[roundIdx].matches;
    let cost = 0;
    for (let mIdx = 0; mIdx < matches.length; mIdx++) {
      const m = matches[mIdx];
      cost +=
        playerCourtCost(m.p1) +
        playerCourtCost(m.p2) +
        playerCourtCost(m.p3) +
        playerCourtCost(m.p4);
    }
    return cost;
  }

  const roundOrder = Array.from({ length: numRounds }, (_, i) => i);

  function descend1Round(): void {
    for (let sweep = 0; sweep < 20; sweep++) {
      let improved = false;
      for (let i = roundOrder.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [roundOrder[i], roundOrder[j]] = [roundOrder[j], roundOrder[i]];
      }

      for (const r of roundOrder) {
        const matches = schedule.rounds[r].matches;
        if (matches.length !== numCourts) continue;

        const oldLocal = roundActiveCost(r);
        const oldRow = [...assignment[r]];
        adjustRoundAssignment(r, -1);

        let bestRow = oldRow;
        let bestLocal = oldLocal;

        for (let pIdx = 0; pIdx < perms.length; pIdx++) {
          const perm = perms[pIdx];
          for (let mIdx = 0; mIdx < numCourts; mIdx++) {
            assignment[r][mIdx] = perm[mIdx];
          }
          adjustRoundAssignment(r, 1);
          const localCost = roundActiveCost(r);
          if (localCost < bestLocal - 1e-9) {
            bestLocal = localCost;
            bestRow = [...perm];
          }
          adjustRoundAssignment(r, -1);
        }

        assignment[r] = bestRow;
        adjustRoundAssignment(r, 1);
        if (bestLocal < oldLocal - 1e-9) {
          improved = true;
        }
      }

      if (!improved) break;
    }
  }

  const maxRestarts = numCourts >= 5 ? 2 : 4;
  for (let restart = 0; restart < maxRestarts; restart++) {
    courtCounts.fill(0);

    if (restart === 0) {
      // Start from the already court-aware assignment produced by the constructive search
      for (let r = 0; r < numRounds; r++) {
        const matches = schedule.rounds[r].matches;
        if (matches.length !== numCourts) continue;
        for (let mIdx = 0; mIdx < numCourts; mIdx++) {
          assignment[r][mIdx] = matches[mIdx].courtId;
        }
        adjustRoundAssignment(r, 1);
      }
    } else if (restart === 1) {
      // Greedy sequential round initialization
      for (let r = 0; r < numRounds; r++) {
        const matches = schedule.rounds[r].matches;
        if (matches.length !== numCourts) continue;
        let bestRow = perms[0];
        let bestLocal = Infinity;
        for (let pIdx = 0; pIdx < perms.length; pIdx++) {
          const perm = perms[pIdx];
          for (let mIdx = 0; mIdx < numCourts; mIdx++) assignment[r][mIdx] = perm[mIdx];
          adjustRoundAssignment(r, 1);
          const localCost = roundActiveCost(r);
          if (localCost < bestLocal) {
            bestLocal = localCost;
            bestRow = perm;
          }
          adjustRoundAssignment(r, -1);
        }
        assignment[r] = [...bestRow];
        adjustRoundAssignment(r, 1);
      }
    } else {
      // Perturb best known solution on 2 random rounds
      for (let r = 0; r < numRounds; r++) {
        assignment[r] = [...bestAssignment[r]];
      }
      for (let k = 0; k < 2; k++) {
        const r = Math.floor(Math.random() * numRounds);
        if (schedule.rounds[r].matches.length === numCourts) {
          assignment[r] = [...perms[Math.floor(Math.random() * perms.length)]];
        }
      }
      for (let r = 0; r < numRounds; r++) {
        if (schedule.rounds[r].matches.length === numCourts) {
          adjustRoundAssignment(r, 1);
        }
      }
    }

    descend1Round();

    // Only run 2-round simultaneous swap search on restart 0 or 1 if still not at 0 violations
    if (restart <= 1 && !isZeroCourtBandViolation()) {
      let currentTotal = totalCourtCost();
      let outerImproved = true;
      let passes = 0;
      while (outerImproved && passes < 4) {
        outerImproved = false;
        passes++;
        let found2Opt = false;
        for (let r1 = 0; r1 < numRounds && !found2Opt; r1++) {
          if (schedule.rounds[r1].matches.length !== numCourts) continue;
          for (let r2 = r1 + 1; r2 < numRounds && !found2Opt; r2++) {
            if (schedule.rounds[r2].matches.length !== numCourts) continue;
            for (const [m1a, m1b] of courtPairs) {
              swapTwoMatchesInRound(r1, m1a, m1b);
              for (const [m2a, m2b] of courtPairs) {
                swapTwoMatchesInRound(r2, m2a, m2b);
                const newTotal = totalCourtCost();
                if (newTotal < currentTotal - 1e-9) {
                  currentTotal = newTotal;
                  outerImproved = true;
                  found2Opt = true;
                  break;
                }
                swapTwoMatchesInRound(r2, m2a, m2b);
              }
              if (!found2Opt) {
                swapTwoMatchesInRound(r1, m1a, m1b);
              } else {
                break;
              }
            }
          }
        }
        if (outerImproved) {
          descend1Round();
          currentTotal = totalCourtCost();
          if (isZeroCourtBandViolation()) break;
        }
      }
    }

    const finalCost = totalCourtCost();
    if (finalCost < bestCost - 1e-9) {
      bestCost = finalCost;
      bestAssignment = assignment.map(row => [...row]);
    }

    if (isZeroCourtBandViolation() && bestCost <= finalCost + 1e-9) {
      break;
    }
  }

  // Apply best court assignments and keep matches sorted by courtId ascending
  for (let r = 0; r < numRounds; r++) {
    const matches = schedule.rounds[r].matches;
    if (matches.length !== numCourts) continue;
    const row = bestAssignment[r];
    for (let mIdx = 0; mIdx < matches.length; mIdx++) {
      matches[mIdx].courtId = row[mIdx];
    }
    matches.sort((a, b) => a.courtId - b.courtId);
  }
}

interface PriorityScore {
  // Priority 1: No duplicate partnerships
  duplicatePartnerships: number;
  // Priority 2: Equal number of games facing camera
  cameraBandViolations: number;
  cameraPersonalExcess: number;
  cameraVariance: number;
  // Priority 3: Equal number of games on each court
  courtBandViolations: number;
  courtExcessSpread: number;
  courtVariance: number;
  // Priority 4 (Non-critical): No 100% male vs 100% female games
  allMaleVsAllFemaleCount: number;
  // Minor tie-breaker
  duplicateFoursomesCount: number;
}

function computePriorityScore(
  stats: PlayerStats[],
  metrics: SchedulerMetrics,
  numPlayers: number,
  numCourts: number
): PriorityScore {
  const activeStats = stats.slice(0, numPlayers);

  // Priority 1: count total duplicate partnerships
  const pairCounts = new Map<string, number>();
  activeStats.forEach(s => {
    s.partners.forEach(pid => {
      const key = s.playerId < pid ? `${s.playerId}-${pid}` : `${pid}-${s.playerId}`;
      pairCounts.set(key, (pairCounts.get(key) || 0) + 1);
    });
  });
  let duplicatePartnerships = 0;
  pairCounts.forEach(c => {
    const actual = c / 2;
    if (actual > 1) duplicatePartnerships += actual - 1;
  });

  // Priority 2: camera equality
  let totalFar = 0;
  activeStats.forEach(s => { totalFar += s.farSideGames; });
  const meanFar = totalFar / Math.max(1, activeStats.length);
  let cameraPersonalExcess = 0;
  let cameraVariance = 0;
  activeStats.forEach(s => {
    const diff = Math.abs(s.farSideGames - s.nearSideGames);
    cameraPersonalExcess += Math.max(0, diff - (s.gamesPlayed % 2));
    cameraVariance +=
      Math.pow(s.farSideGames - s.gamesPlayed / 2, 2) * 2 +
      Math.pow(s.farSideGames - meanFar, 2);
  });

  // Priority 3: court equality
  let courtExcessSpread = 0;
  let courtVariance = 0;
  activeStats.forEach(s => {
    const detail = metrics.courtParityDetails.find(d => d.playerId === s.playerId);
    const idealSpread = s.gamesPlayed % numCourts === 0 ? 0 : 1;
    if (detail) {
      courtExcessSpread += Math.max(0, detail.spread - idealSpread);
      courtVariance += detail.variance;
    }
  });

  return {
    duplicatePartnerships,
    cameraBandViolations: metrics.cameraBandViolations,
    cameraPersonalExcess,
    cameraVariance,
    courtBandViolations: metrics.courtBandViolations,
    courtExcessSpread,
    courtVariance,
    allMaleVsAllFemaleCount: metrics.allMaleVsAllFemaleCount,
    duplicateFoursomesCount: metrics.duplicateFoursomesCount,
  };
}

/**
 * Strict lexicographical comparison enforcing exact priority order:
 * 1. No duplicate partnership
 * 2. Equal number of games facing camera
 * 3. Equal number of games on each court
 * 4. No 100% male vs 100% female games (non-critical)
 */
function isBetterPriorityScore(a: PriorityScore, b: PriorityScore): boolean {
  const eps = 1e-6;
  // Priority 1
  if (a.duplicatePartnerships !== b.duplicatePartnerships) {
    return a.duplicatePartnerships < b.duplicatePartnerships;
  }
  // Priority 2
  if (a.cameraBandViolations !== b.cameraBandViolations) {
    return a.cameraBandViolations < b.cameraBandViolations;
  }
  if (a.cameraPersonalExcess !== b.cameraPersonalExcess) {
    return a.cameraPersonalExcess < b.cameraPersonalExcess;
  }
  if (Math.abs(a.cameraVariance - b.cameraVariance) > eps) {
    return a.cameraVariance < b.cameraVariance;
  }
  // Priority 3
  if (a.courtBandViolations !== b.courtBandViolations) {
    return a.courtBandViolations < b.courtBandViolations;
  }
  if (a.courtExcessSpread !== b.courtExcessSpread) {
    return a.courtExcessSpread < b.courtExcessSpread;
  }
  if (Math.abs(a.courtVariance - b.courtVariance) > eps) {
    return a.courtVariance < b.courtVariance;
  }
  // Priority 4 (non-critical)
  if (a.allMaleVsAllFemaleCount !== b.allMaleVsAllFemaleCount) {
    return a.allMaleVsAllFemaleCount < b.allMaleVsAllFemaleCount;
  }
  // Minor tie-breaker
  return a.duplicateFoursomesCount < b.duplicateFoursomesCount;
}

/**
 * Generates an optimized schedule strictly following the priority hierarchy:
 * 1. No duplicate partnership (Critical)
 * 2. Equal number of games facing camera (Critical)
 * 3. Equal number of games on each court (Critical)
 * 4. No 100% male vs 100% female games (Non-critical)
 */
export function generateSchedule(
  numPlayers: number,
  playerRoster: Player[],
  targetGames: number,
  maxIterations = 150,
  requestedCourts?: number
): { schedule: Schedule; stats: PlayerStats[]; metrics: SchedulerMetrics } | null {
  const numCourts = resolveNumCourts(numPlayers, requestedCourts);
  const numRounds = calculateRequiredRounds(numPlayers, targetGames, numCourts);
  const activePerRound = numCourts * 4;
  const byesPerRound = numPlayers - activePerRound;
  // Consecutive byes can only be strictly avoided when byesPerRound <= activePerRound,
  // and when numPlayers === 2 * activePerRound only if each half has enough distinct partners.
  const canAvoidConsecutiveByes =
    byesPerRound <= activePerRound &&
    (numPlayers !== 2 * activePerRound || targetGames <= activePerRound - 1);

  const genderMap = new Map<number, Gender>();
  for (let i = 1; i <= numPlayers; i++) {
    const p = playerRoster.find(item => item.id === i);
    genderMap.set(i, p?.gender || (i % 2 === 0 ? 'F' : 'M'));
  }

  let bestSchedule: Schedule | null = null;
  let bestScore: PriorityScore | null = null;
  let bestAnalysis: { stats: PlayerStats[]; metrics: SchedulerMetrics } | null = null;

  const startTime = Date.now();

  for (let attempt = 0; attempt < maxIterations; attempt++) {
    // Wall-clock guard once at least one valid schedule has been found
    if (bestSchedule && Date.now() - startTime > 1200) {
      break;
    }

    const preferNoGenderMismatch = attempt % 3 !== 2;
    const enforceUniqueFoursomes = attempt < Math.floor(maxIterations * 0.85) || bestSchedule !== null;
    const enforceNoConsecutiveByes =
      canAvoidConsecutiveByes && (attempt < Math.floor(maxIterations * 0.75) || bestSchedule !== null);

    let schedule = tryGenerateSingleSchedule(
      numPlayers,
      numRounds,
      numCourts,
      genderMap,
      preferNoGenderMismatch,
      enforceUniqueFoursomes,
      enforceNoConsecutiveByes
    );

    // If strict gender avoidance failed to form a Priority-1-valid schedule, immediately retry without it
    if (!schedule && preferNoGenderMismatch) {
      schedule = tryGenerateSingleSchedule(
        numPlayers,
        numRounds,
        numCourts,
        genderMap,
        false,
        enforceUniqueFoursomes,
        enforceNoConsecutiveByes
      );
    }

    if (schedule) {
      // Optimize Priority #2 (Equal games facing camera) without altering partnerships or gender matchups
      optimizeCameraFacingSides(schedule, numPlayers);
      // Optimize Priority #3 (Equal games on each court) without altering partnerships, camera sides, or gender matchups
      optimizeCourtAssignments(schedule, numPlayers, numCourts);

      const analysis = analyzeSchedule(schedule, numPlayers, playerRoster, numCourts);
      const metrics = analysis.metrics;

      // Priority #1 & structural integrity check
      const isStrictlyValid =
        (!enforceNoConsecutiveByes || !metrics.hasConsecutiveByes) &&
        metrics.maxPartnershipOccurrences <= 1 &&
        metrics.minGamesPlayed >= targetGames;

      if (isStrictlyValid) {
        const score = computePriorityScore(analysis.stats, metrics, numPlayers, numCourts);

        if (!bestScore || isBetterPriorityScore(score, bestScore)) {
          bestScore = score;
          bestSchedule = schedule;
          bestAnalysis = analysis;

          // Early exit when all 4 priorities + foursome uniqueness reach theoretical perfection
          if (
            score.duplicatePartnerships === 0 &&
            score.cameraBandViolations === 0 &&
            score.cameraPersonalExcess === 0 &&
            score.courtBandViolations === 0 &&
            score.courtExcessSpread === 0 &&
            score.allMaleVsAllFemaleCount === 0 &&
            score.duplicateFoursomesCount === 0
          ) {
            break;
          }
        }
      }
    }
  }

  if (bestSchedule && bestAnalysis) {
    return {
      schedule: bestSchedule,
      stats: bestAnalysis.stats,
      metrics: bestAnalysis.metrics,
    };
  }

  return null;
}

function tryGenerateSingleSchedule(
  numPlayers: number,
  numRounds: number,
  numCourts: number,
  genderMap: Map<number, Gender>,
  avoidAllMaleVsAllFemale: boolean,
  enforceUniqueFoursomes: boolean,
  enforceNoConsecutiveByes: boolean
): Schedule | null {
  const rounds: Round[] = [];

  const activePerRound = numCourts * 4;

  // Track global state for current schedule draft
  const partnershipMatrix: boolean[][] = Array.from({ length: numPlayers + 1 }, () =>
    Array(numPlayers + 1).fill(false)
  );
  const foursomesSet = new Set<string>();
  const courtCounts: number[][] = Array.from({ length: numPlayers + 1 }, () => Array(numCourts + 1).fill(0));
  const byeHistory: number[][] = Array.from({ length: numPlayers + 1 }, () => []); // player -> list of rounds on bye
  const playCounts = Array(numPlayers + 1).fill(0); // player -> total games

  for (let r = 1; r <= numRounds; r++) {
    // 1. SELECT THE BYE POOL (B players)
    const B = numPlayers - activePerRound;
    let roundByes: number[] = [];

    if (B > 0) {
      const lastRound = r - 1;
      const candidates: number[] = [];

      if (enforceNoConsecutiveByes) {
        for (let p = 1; p <= numPlayers; p++) {
          if (!byeHistory[p].includes(lastRound)) {
            candidates.push(p);
          }
        }
        if (candidates.length < B) {
          return null;
        }
      } else {
        for (let p = 1; p <= numPlayers; p++) {
          candidates.push(p);
        }
      }

      // Balance byes evenly across all players (fewest total byes, most games played, least recent bye)
      candidates.sort((pA, pB) => {
        const byesA = byeHistory[pA].length;
        const byesB = byeHistory[pB].length;
        if (byesA !== byesB) return byesA - byesB;

        const playsA = playCounts[pA];
        const playsB = playCounts[pB];
        if (playsA !== playsB) return playsB - playsA;

        if (enforceNoConsecutiveByes) {
          const lastByeA = byeHistory[pA].length > 0 ? byeHistory[pA][byeHistory[pA].length - 1] : 0;
          const lastByeB = byeHistory[pB].length > 0 ? byeHistory[pB][byeHistory[pB].length - 1] : 0;
          if (lastByeA !== lastByeB) return lastByeA - lastByeB;
        }

        return Math.random() - 0.5;
      });

      roundByes = candidates.slice(0, B);
    }

    const activePlayers = [];
    for (let p = 1; p <= numPlayers; p++) {
      if (!roundByes.includes(p)) {
        activePlayers.push(p);
      }
    }

    // 2. ASSIGN ACTIVE PLAYERS TO COURTS (Priority 1: Zero duplicate partnerships, guided by Priority 3 court balance)
    let assignedMatches: CourtMatch[] = [];
    let assignedSuccessfully = false;

    for (let courtAttempt = 0; courtAttempt < 40; courtAttempt++) {
      // Use court-aware ordering on most attempts to naturally balance court distribution
      const useCourtGuidance = courtAttempt < 30;
      const shuffledActive = [...activePlayers].sort(() => Math.random() - 0.5);
      const tempMatches: CourtMatch[] = [];
      let nodesVisited = 0;
      const maxNodes = 6000;

      function backtrackCourts(courtId: number, pool: number[]): boolean {
        if (courtId === numCourts + 1) {
          return true;
        }
        if (++nodesVisited > maxNodes) {
          return false;
        }

        // Order pool so players with fewer games on courtId (and more games already on remaining courts) are tried first
        let orderedPool = pool;
        if (useCourtGuidance && pool.length > 4) {
          const remainingCourts = numCourts - courtId;
          orderedPool = [...pool].sort((a, b) => {
            const countDiff = courtCounts[a][courtId] - courtCounts[b][courtId];
            if (countDiff !== 0) return countDiff;
            if (remainingCourts > 0) {
              let remA = 0;
              let remB = 0;
              for (let c = courtId + 1; c <= numCourts; c++) {
                remA += courtCounts[a][c];
                remB += courtCounts[b][c];
              }
              if (remA !== remB) return remB - remA; // higher count on later courts placed here first
            }
            return Math.random() - 0.5;
          });
        }

        const p1 = orderedPool[0];

        for (let idx2 = 1; idx2 < orderedPool.length; idx2++) {
          const p2 = orderedPool[idx2];
          // Priority #1: Partnership (p1, p2) must not already exist
          if (partnershipMatrix[p1][p2]) continue;

          for (let idx3 = 1; idx3 < orderedPool.length; idx3++) {
            if (idx3 === idx2) continue;
            const p3 = orderedPool[idx3];

            for (let idx4 = idx3 + 1; idx4 < orderedPool.length; idx4++) {
              if (idx4 === idx2) continue;
              const p4 = orderedPool[idx4];

              // Priority #1: Partnership (p3, p4) must not already exist
              if (partnershipMatrix[p3][p4]) continue;

              // Unique foursome check when enabled
              const sortedFoursome = [p1, p2, p3, p4].sort((a, b) => a - b).join(',');
              if (enforceUniqueFoursomes && foursomesSet.has(sortedFoursome)) continue;

              // Priority #4 (Non-critical): Avoid 100% male vs 100% female when enabled for this attempt
              if (avoidAllMaleVsAllFemale && isAllMaleVsAllFemale(p1, p2, p3, p4, genderMap)) {
                continue;
              }

              tempMatches.push({ courtId, p1, p2, p3, p4 });

              partnershipMatrix[p1][p2] = true;
              partnershipMatrix[p2][p1] = true;
              partnershipMatrix[p3][p4] = true;
              partnershipMatrix[p4][p3] = true;
              const hadFoursome = foursomesSet.has(sortedFoursome);
              foursomesSet.add(sortedFoursome);

              const nextPool = orderedPool.filter(p => p !== p1 && p !== p2 && p !== p3 && p !== p4);
              if (backtrackCourts(courtId + 1, nextPool)) {
                return true;
              }

              partnershipMatrix[p1][p2] = false;
              partnershipMatrix[p2][p1] = false;
              partnershipMatrix[p3][p4] = false;
              partnershipMatrix[p4][p3] = false;
              if (!hadFoursome) {
                foursomesSet.delete(sortedFoursome);
              }
              tempMatches.pop();
            }
          }
        }
        return false;
      }

      if (backtrackCourts(1, shuffledActive)) {
        assignedMatches = tempMatches;
        assignedSuccessfully = true;
        break;
      }
    }

    if (!assignedSuccessfully) {
      return null;
    }

    // 3. COMMIT ROUND STATE ON SUCCESS
    roundByes.forEach(pid => {
      byeHistory[pid].push(r);
    });

    assignedMatches.forEach(match => {
      const { courtId, p1, p2, p3, p4 } = match;
      playCounts[p1]++;
      playCounts[p2]++;
      playCounts[p3]++;
      playCounts[p4]++;
      courtCounts[p1][courtId]++;
      courtCounts[p2][courtId]++;
      courtCounts[p3][courtId]++;
      courtCounts[p4][courtId]++;
    });

    rounds.push({
      roundNumber: r,
      matches: assignedMatches,
      byes: roundByes,
    });
  }

  return { rounds };
}

/**
 * Generates the precise clipboard-ready Markdown structure requested.
 */
export function generateScheduleMarkdown(
  schedule: Schedule,
  numPlayers: number,
  playerRoster: Player[],
  courtConfigs: CourtConfig[],
  requestedCourts?: number,
  p1OnCameraSide = false
): string {
  const effectiveCourts = resolveNumCourts(numPlayers, requestedCourts);
  let markdown = '';

  // Part 1: Player ID Index
  markdown += `### Part 1: Player ID Index\n\n`;
  markdown += `| Player ID | Name | Gender |\n`;
  markdown += `| :---: | :--- | :---: |\n`;
  for (let i = 1; i <= numPlayers; i++) {
    const player = playerRoster.find(p => p.id === i) || { id: i, name: `Player ${i}`, gender: i % 2 === 0 ? 'F' : 'M' };
    const genderLabel = player.gender === 'F' ? 'Female' : 'Male';
    markdown += `| **${player.id}** | ${player.name} | ${genderLabel} |\n`;
  }
  markdown += `\n`;

  // Part 2: Master Round Schedule
  markdown += `### Part 2: Master Round Schedule\n\n`;

  schedule.rounds.forEach(round => {
    markdown += `### Round ${round.roundNumber}\n`;
    markdown += p1OnCameraSide
      ? `| Court | P1 (Near Side) | P2 (Near Side) | P3 (Far Side) | P4 (Far Side) | Bye Pool |\n`
      : `| Court | P1 (Far Side) | P2 (Far Side) | P3 (Near Side) | P4 (Near Side) | Bye Pool |\n`;
    markdown += `| :---: | :--- | :--- | :--- | :--- | :--- |\n`;

    // Map of Court IDs to their Match
    const matchesMap = new Map<number, CourtMatch>();
    round.matches.forEach(m => matchesMap.set(m.courtId, m));

    // Bye pool string
    const byeString = round.byes.length > 0
      ? round.byes.map(bid => {
          const p = playerRoster.find(item => item.id === bid) || { id: bid, name: `Player ${bid}` };
          const g = p.gender ? ` (${p.gender})` : '';
          return `[${p.id}] ${p.name}${g}`;
        }).join(', ')
      : '_None_';

    for (let c = 1; c <= effectiveCourts; c++) {
      const match = matchesMap.get(c);
      if (!match) {
        markdown += `| **${c}** | - | - | - | - | ${c === 1 ? byeString : ''} |\n`;
        continue;
      }

      const p1Player = playerRoster.find(p => p.id === match.p1) || { id: match.p1, name: `Player ${match.p1}` };
      const p2Player = playerRoster.find(p => p.id === match.p2) || { id: match.p2, name: `Player ${match.p2}` };
      const p3Player = playerRoster.find(p => p.id === match.p3) || { id: match.p3, name: `Player ${match.p3}` };
      const p4Player = playerRoster.find(p => p.id === match.p4) || { id: match.p4, name: `Player ${match.p4}` };

      // Get court config tag
      const config = courtConfigs.find(cfg => cfg.courtId === c) || { courtId: c, p1Tag: 'S' };
      const p1TagVal = config.p1Tag === 'S' ? '[S]' : '[R]';
      const p3TagVal = config.p1Tag === 'S' ? '[R]' : '[S]';

      const g1 = p1Player.gender ? ` (${p1Player.gender})` : '';
      const g2 = p2Player.gender ? ` (${p2Player.gender})` : '';
      const g3 = p3Player.gender ? ` (${p3Player.gender})` : '';
      const g4 = p4Player.gender ? ` (${p4Player.gender})` : '';

      const cell1 = `[${p1Player.id}]${p1TagVal} <br><small>${p1Player.name}${g1}</small>`;
      const cell2 = `[${p2Player.id}] <br><small>${p2Player.name}${g2}</small>`;
      const cell3 = `[${p3Player.id}]${p3TagVal} <br><small>${p3Player.name}${g3}</small>`;
      const cell4 = `[${p4Player.id}] <br><small>${p4Player.name}${g4}</small>`;

      const colBye = c === 1 ? byeString : '';

      markdown += `| **${c}** | ${cell1} | ${cell2} | ${cell3} | ${cell4} | ${colBye} |\n`;
    }
    markdown += `\n`;
  });

  return markdown;
}

export function generateGoogleSheetsFormat(
  schedule: Schedule,
  numPlayers: number,
  playerRoster: Player[],
  courtConfigs: CourtConfig[],
  requestedCourts?: number,
  p1OnCameraSide = false
): string {
  const effectiveCourts = resolveNumCourts(numPlayers, requestedCourts);
  const rows: string[] = [];
  
  // Headers
  rows.push(
    p1OnCameraSide
      ? "Round\tCourt\tP1 (Near Right)\tP2 (Near Left)\tP3 (Far Left)\tP4 (Far Right)\tBye Pool"
      : "Round\tCourt\tP1 (Far Left)\tP2 (Far Right)\tP3 (Near Right)\tP4 (Near Left)\tBye Pool"
  );
  
  schedule.rounds.forEach(round => {
    // Map of Court IDs to their Match
    const matchesMap = new Map<number, CourtMatch>();
    round.matches.forEach(m => matchesMap.set(m.courtId, m));

    const byeString = round.byes.length > 0
      ? round.byes.map(bid => {
          const p = playerRoster.find(item => item.id === bid) || { id: bid, name: `Player ${bid}` };
          const g = p.gender ? ` (${p.gender})` : '';
          return `[${p.id}] ${p.name}${g}`;
        }).join(', ')
      : 'None';

    for (let c = 1; c <= effectiveCourts; c++) {
      const match = matchesMap.get(c);
      if (!match) {
        rows.push(`Round ${round.roundNumber}\tCourt ${c}\t-\t-\t-\t-\t${c === 1 ? byeString : ''}`);
        continue;
      }

      const p1Player = playerRoster.find(p => p.id === match.p1) || { id: match.p1, name: `Player ${match.p1}` };
      const p2Player = playerRoster.find(p => p.id === match.p2) || { id: match.p2, name: `Player ${match.p2}` };
      const p3Player = playerRoster.find(p => p.id === match.p3) || { id: match.p3, name: `Player ${match.p3}` };
      const p4Player = playerRoster.find(p => p.id === match.p4) || { id: match.p4, name: `Player ${match.p4}` };

      // Get court config tag
      const config = courtConfigs.find(cfg => cfg.courtId === c) || { courtId: c, p1Tag: 'S' };
      const p1TagVal = config.p1Tag === 'S' ? '(S)' : '(R)';
      const p3TagVal = config.p1Tag === 'S' ? '(R)' : '(S)';

      const g1 = p1Player.gender ? ` [${p1Player.gender}]` : '';
      const g2 = p2Player.gender ? ` [${p2Player.gender}]` : '';
      const g3 = p3Player.gender ? ` [${p3Player.gender}]` : '';
      const g4 = p4Player.gender ? ` [${p4Player.gender}]` : '';

      const cell1 = `[${p1Player.id}] ${p1Player.name}${g1} ${p1TagVal}`;
      const cell2 = `[${p2Player.id}] ${p2Player.name}${g2}`;
      const cell3 = `[${p3Player.id}] ${p3Player.name}${g3} ${p3TagVal}`;
      const cell4 = `[${p4Player.id}] ${p4Player.name}${g4}`;

      const colBye = c === 1 ? byeString : '';

      rows.push(`Round ${round.roundNumber}\tCourt ${c}\t${cell1}\t${cell2}\t${cell3}\t${cell4}\t${colBye}`);
    }
  });

  // Player Roster Sheet Section
  rows.push("");
  rows.push("");
  rows.push("--- PLAYER ROSTER (PASTE TO SEPARATE SHEET/TAB) ---");
  rows.push("Player ID\tPlayer Name\tGender\tStatus");
  playerRoster.forEach(p => {
    rows.push(`${p.id}\t${p.name}\t${p.gender === 'F' ? 'Female' : 'Male'}\tActive`);
  });

  return rows.join('\n');
}

export function generateTextFormat(
  schedule: Schedule,
  numPlayers: number,
  playerRoster: Player[],
  courtConfigs: CourtConfig[],
  requestedCourts?: number,
  p1OnCameraSide = false
): string {
  const effectiveCourts = resolveNumCourts(numPlayers, requestedCourts);
  let text = '';
  text += `==================================================\n`;
  text += `PICKLEBALL ROTATION SCHEDULER - TOURNAMENT REPORT\n`;
  text += `==================================================\n`;
  text += `Total Players: ${numPlayers} | Courts in Use: ${effectiveCourts}\n\n`;

  text += `PLAYER INDEX:\n`;
  for (let i = 1; i <= numPlayers; i++) {
    const player = playerRoster.find(p => p.id === i) || { id: i, name: `Player ${i}`, gender: i % 2 === 0 ? 'F' : 'M' };
    const gText = player.gender === 'F' ? 'Female' : 'Male';
    text += `  ID #${player.id.toString().padEnd(2)} : ${player.name.padEnd(20)} [${gText}]\n`;
  }
  text += `\n`;

  text += `==================================================\n`;
  text += `ROUND ASSIGNMENTS (PRIORITIES: 1. NO DUP PARTNERS | 2. CAMERA | 3. COURTS | 4. M-VS-F)\n`;
  text += `==================================================\n\n`;

  schedule.rounds.forEach(round => {
    text += `--------------------------------------------------\n`;
    text += `ROUND ${round.roundNumber}\n`;
    text += `--------------------------------------------------\n`;

    const matchesMap = new Map<number, CourtMatch>();
    round.matches.forEach(m => matchesMap.set(m.courtId, m));

    const byeString = round.byes.length > 0
      ? round.byes.map(bid => {
          const p = playerRoster.find(item => item.id === bid) || { id: bid, name: `Player ${bid}` };
          const gText = p.gender ? ` (${p.gender})` : '';
          return `[${p.id}] ${p.name}${gText}`;
        }).join(', ')
      : 'None';

    for (let c = 1; c <= effectiveCourts; c++) {
      const match = matchesMap.get(c);
      if (!match) {
        text += `COURT ${c}: No match scheduled\n`;
        continue;
      }

      const p1Player = playerRoster.find(p => p.id === match.p1) || { id: match.p1, name: `Player ${match.p1}` };
      const p2Player = playerRoster.find(p => p.id === match.p2) || { id: match.p2, name: `Player ${match.p2}` };
      const p3Player = playerRoster.find(p => p.id === match.p3) || { id: match.p3, name: `Player ${match.p3}` };
      const p4Player = playerRoster.find(p => p.id === match.p4) || { id: match.p4, name: `Player ${match.p4}` };

      const config = courtConfigs.find(cfg => cfg.courtId === c) || { courtId: c, p1Tag: 'S' };
      const p1TagVal = config.p1Tag === 'S' ? 'Server' : 'Receiver';
      const p3TagVal = config.p1Tag === 'S' ? 'Receiver' : 'Server';

      const g1 = p1Player.gender ? ` (${p1Player.gender})` : '';
      const g2 = p2Player.gender ? ` (${p2Player.gender})` : '';
      const g3 = p3Player.gender ? ` (${p3Player.gender})` : '';
      const g4 = p4Player.gender ? ` (${p4Player.gender})` : '';

      text += `COURT ${c}:\n`;
      if (p1OnCameraSide) {
        text += `  - Near Side (Camera Side): [${p1Player.id}] ${p1Player.name}${g1} (${p1TagVal}) & [${p2Player.id}] ${p2Player.name}${g2}\n`;
        text += `  - Far Side  (Camera Face): [${p3Player.id}] ${p3Player.name}${g3} (${p3TagVal}) & [${p4Player.id}] ${p4Player.name}${g4}\n`;
      } else {
        text += `  - Far Side  (Camera Face): [${p1Player.id}] ${p1Player.name}${g1} (${p1TagVal}) & [${p2Player.id}] ${p2Player.name}${g2}\n`;
        text += `  - Near Side (Camera Back): [${p3Player.id}] ${p3Player.name}${g3} (${p3TagVal}) & [${p4Player.id}] ${p4Player.name}${g4}\n`;
      }
    }

    text += `BYE POOL: ${byeString}\n\n`;
  });

  return text;
}
