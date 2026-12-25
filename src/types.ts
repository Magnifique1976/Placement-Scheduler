/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type Gender = 'M' | 'F';

export interface Player {
  id: number; // 1-indexed Player ID
  name: string;
  gender?: Gender;
}

export type TagType = 'S' | 'R'; // [S] = First Server, [R] = First Receiver

export type VenueLayout = '2x2' | 'row' | 'column';
export type CourtOrientation = 'vertical' | 'horizontal';
export type CameraSide = 'top' | 'bottom' | 'left' | 'right';
export type CameraLocation = 'center' | 'top' | 'bottom' | 'left' | 'right' | 'custom';

// Each court defines whether P1 is 'S' or 'R'
export interface CourtConfig {
  courtId: number; // 1, 2, 3, 4
  p1Tag: TagType;
}

export interface CourtMatch {
  courtId: number; // 1, 2, 3, 4
  p1: number; // Player ID at Position 1 (Far Side, Left, Tag)
  p2: number; // Player ID at Position 2 (Far Side, Right)
  p3: number; // Player ID at Position 3 (Near Side, Right, Tag)
  p4: number; // Player ID at Position 4 (Near Side, Left)
}

export interface Round {
  roundNumber: number;
  matches: CourtMatch[];
  byes: number[]; // Player IDs sitting out this round
}

export interface Schedule {
  rounds: Round[];
}

export interface PlayerStats {
  playerId: number;
  playerName: string;
  gender: Gender;
  gamesPlayed: number;
  byesCount: number;
  consecutiveByes: boolean;
  courtDistribution: { [courtId: number]: number }; // How many times played on court 1, 2, 3, 4
  farSideGames: number; // How many times played P1 or P2
  nearSideGames: number; // How many times played P3 or P4
  partners: number[]; // Player IDs played with as teammates
  history: {
    roundNumber: number;
    courtId: number | null; // null if bye
    position: 'P1' | 'P2' | 'P3' | 'P4' | 'BYE';
  }[];
}

export interface SchedulerMetrics {
  hasConsecutiveByes: boolean;
  maxPartnershipOccurrences: number; // Priority 1: Target = 1 (0 duplicate partnerships)
  duplicateFoursomesCount: number; // Target = 0
  minGamesPlayed: number;
  maxGamesPlayed: number;
  allMaleVsAllFemaleCount: number; // Priority 4 (Non-critical): Target = 0
  cameraBalanceDetails: {
    playerId: number;
    ratio: number; // Target = 0.5 (50%)
  }[];
  minFarSideGames: number;
  maxFarSideGames: number;
  maxCameraSpread: number; // Priority 2: max(farSideGames) - min(farSideGames)
  cameraBandViolations: number; // Priority 2: count of players outside optimal equal band
  courtParityDetails: {
    playerId: number;
    variance: number;
    spread: number; // maxCourtCount - minCourtCount for this player
  }[];
  maxCourtSpread: number; // Priority 3: max court spread across all players
  courtBandViolations: number; // Priority 3: count of player-court entries outside optimal equal band
}
