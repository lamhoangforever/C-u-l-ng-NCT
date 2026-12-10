export type Category = 'MD' | 'WD' | 'XD';
export type Gender = 'M' | 'F';
export type SkillTier = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H';
export type PairingMode = 'tier_balanced' | 'random_selected' | 'balanced_elo';
export type PairingRule =
  | 'A-H'
  | 'B-G'
  | 'C-F'
  | 'D-E'
  | 'A-F'
  | 'B-E'
  | 'C-D'
  | 'A-D'
  | 'B-C'
  | 'custom'
  | 'balanced';
export type MatchStage = 'group' | 'playoff' | 'semi' | 'final' | 'final_round_robin';
export type MatchStatus = 'scheduled' | 'live' | 'completed';
export type NotificationType = 'next_match' | 'match_finished' | 'court_call' | 'draw_complete';
export type BestOfSets = 1 | 3 | 5;

export interface MatchFormatRule {
  bestOf: BestOfSets;
  pointsPerSet: number;
}

export interface Athlete {
  id: string;
  name: string;
  gender: Gender;
  tier: SkillTier;
  skill: number; // 1.0 to 10.0
  categories: Category[];
  crossGenderEligible?: boolean;
  note?: string;
}

export interface Pair {
  id: string;
  category: Category;
  name: string;
  playerIds: [string, string];
  playerNames: [string, string];
  playerSkills: [number, number];
  playerTiers: [SkillTier, SkillTier];
  pairingRule: PairingRule;
  combinedSkill: number;
  seed: number;
  groupId: string;
  drawnByAthleteId?: string;
  drawnAt?: string;
}

export interface SetScore {
  a: number;
  b: number;
}

export interface Match {
  id: string;
  order: number;
  category: Category;
  stage: MatchStage;
  stageLabel: string;
  groupId?: string;
  court: number;
  scheduledDate: string; // YYYY-MM-DD
  scheduledTime: string; // HH:MM (e.g., "08:00")
  pairAId: string;
  pairBId: string;
  pairAName: string;
  pairBName: string;
  pairASkill: number;
  pairBSkill: number;
  sets: SetScore[];
  setsWonA: number;
  setsWonB: number;
  bestOf?: BestOfSets;
  pointsPerSet?: number;
  status: MatchStatus;
  winnerId: string | null;
  updatedAt: string;
  completedAt?: string;
}

export interface NotificationItem {
  id: string;
  type: NotificationType;
  category?: Category;
  matchId?: string;
  court?: number;
  title: string;
  message: string;
  speechText?: string;
  pairNames?: [string, string];
  createdAt: string;
}

export type AudioVoiceName = 'Kore' | 'Fenrir';

export interface AudioAnnouncementSettings {
  enabled: boolean;
  voiceName: AudioVoiceName;
  announceDraw: boolean;
  announceResults: boolean;
  announceCourtCalls: boolean;
}

export interface StandingRow {
  pairId: string;
  pairName: string;
  groupId: string;
  combinedSkill: number;
  seed: number;
  played: number;
  won: number;
  lost: number;
  setsWon: number;
  setsLost: number;
  pointsFor: number;
  pointsAgainst: number;
  matchPoints: number;
}

export type TournamentStatus = 'active' | 'completed';

export interface TournamentSummary {
  id: string;
  tournamentName: string;
  status: TournamentStatus;
  startDate: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  athleteCount: number;
  pairCount: number;
  matchCount: number;
  completedMatchCount: number;
  champions: Partial<Record<Category, string>>;
}

export interface CategoryDrawConfig {
  allowedTiers: SkillTier[];
  tierPartnerMap: Record<SkillTier, SkillTier[]>;
  groupCount?: number;
}

export interface TournamentState {
  id: string;
  tournamentName: string;
  status: TournamentStatus;
  courtsCount: number;
  bestOf: BestOfSets;
  qualifyingFormat: MatchFormatRule;
  finalFormat: MatchFormatRule;
  categoryDrawConfig: Record<Category, CategoryDrawConfig>;
  startDate: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  matchDurationMinutes: number;
  athletes: Athlete[];
  pairs: Pair[];
  matches: Match[];
  notifications: NotificationItem[];
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export interface AuthStatus {
  authenticated: boolean;
  needsSetup: boolean;
  envConfigured: boolean;
}

export const CATEGORY_LABELS: Record<Category, string> = {
  MD: 'Đôi Nam',
  WD: 'Đôi Nữ',
  XD: 'Đôi Nam Nữ',
};

export const CATEGORY_SHORT: Record<Category, string> = {
  MD: 'Đôi Nam',
  WD: 'Đôi Nữ',
  XD: 'Nam Nữ',
};
