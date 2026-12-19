import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  Check,
  Clock,
  History,
  Lock,
  Moon,
  Pencil,
  Play,
  RotateCcw,
  Save,
  Settings2,
  Sliders,
  Smartphone,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { BestOfSets, Match, MatchStatus, SetScore, TournamentState } from '../types';
import { CATEGORY_SHORT } from '../types';
import {
  getEffectiveMatchFormat,
  isSetFinished,
} from '../lib/tournamentEngine';
import {
  BadmintonMotionDetector,
  cancelMotionSpeech,
  checkMotionWinner,
  formatConciseScoreSpeech,
  formatDurationClock,
  listVietnameseVoices,
  loadMotionHistory,
  loadMotionSettings,
  motionAudio,
  requestDeviceMotionPermission,
  saveMotionHistory,
  saveMotionSettings,
  ScreenWakeLockController,
  speakMotionText,
  type CourtSide,
  type MotionDiagnosticsSnapshot,
  type MotionHistoryRecord,
  type MotionSettings,
  type SensorAxis,
  type TeamId,
  type VoiceGender,
  type VoiceRegion,
} from '../lib/motionScoring';

interface MotionScoreboardViewProps {
  state: TournamentState;
  isAdmin: boolean;
  initialMatchId?: string | null;
  onClearInitialMatch?: () => void;
  onSaveTournamentScore: (
    matchId: string,
    payload: {
      sets: SetScore[];
      court: number;
      status: MatchStatus;
      bestOf?: BestOfSets | null;
      pointsPerSet?: number | null;
    }
  ) => Promise<void>;
  onOpenAdminLogin: () => void;
}

type SubTab = 'board' | 'settings' | 'history';

interface ScoreSnapshot {
  scoreA: number;
  scoreB: number;
  swapped: boolean;
  lastScorer: TeamId | null;
}

const TARGET_PRESETS = [15, 21, 31] as const;

function formatHistoryDate(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${dd}/${mm} · ${hh}:${min}`;
  } catch {
    return iso;
  }
}

export function MotionScoreboardView({
  state,
  isAdmin,
  initialMatchId,
  onClearInitialMatch,
  onSaveTournamentScore,
  onOpenAdminLogin,
}: MotionScoreboardViewProps) {
  const [subTab, setSubTab] = useState<SubTab>('board');
  const [settings, setSettings] = useState<MotionSettings>(() => loadMotionSettings());
  const [history, setHistory] = useState<MotionHistoryRecord[]>(() => loadMotionHistory());
  const [viVoices, setViVoices] = useState<SpeechSynthesisVoice[]>(() => listVietnameseVoices());

  // Linked drawn match (empty = standalone)
  const [linkedMatchId, setLinkedMatchId] = useState<string>(() => initialMatchId ?? '');

  // Team names & scoring rules
  const [nameA, setNameA] = useState('Bên Trái');
  const [nameB, setNameB] = useState('Bên Phải');
  const [targetPoints, setTargetPoints] = useState<number>(21);
  const [deuce, setDeuce] = useState<boolean>(true);
  const [bestOf, setBestOf] = useState<BestOfSets>(1);

  // Live set / match state (stored by true Team A / Team B identity so Swap never corrupts data)
  const [completedSets, setCompletedSets] = useState<SetScore[]>([]);
  const [scoreA, setScoreA] = useState(0);
  const [scoreB, setScoreB] = useState(0);
  const [swapped, setSwapped] = useState(false);
  const [lastScorer, setLastScorer] = useState<TeamId | null>(null);
  const [undoStack, setUndoStack] = useState<ScoreSnapshot[]>([]);

  // Timer & saving feedback
  const [elapsedSec, setElapsedSec] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [savingToTournament, setSavingToTournament] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<{ type: 'ok' | 'warn'; text: string } | null>(null);
  const [editingTeam, setEditingTeam] = useState<TeamId | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [flashSide, setFlashSide] = useState<CourtSide | null>(null);

  // Sensor, Wake Lock & AMOLED Dark Mode
  const [sensorEnabled, setSensorEnabled] = useState(false);
  const [sensorError, setSensorError] = useState<string | null>(null);
  const [zeroSignalWarning, setZeroSignalWarning] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const [darkHintPulse, setDarkHintPulse] = useState(false);
  const [diag, setDiag] = useState<MotionDiagnosticsSnapshot>({
    signalCount: 0,
    x: 0,
    y: 0,
    z: 0,
    gz: 9.8,
    axisValue: 0,
    lastPeak: 0,
    usingFallbackGravityFilter: false,
    faceDownState: 'up',
    faceDownElapsedMs: 0,
  });

  // Refs for stable event listeners & timers
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const scoreARef = useRef(scoreA);
  scoreARef.current = scoreA;
  const scoreBRef = useRef(scoreB);
  scoreBRef.current = scoreB;
  const swappedRef = useRef(swapped);
  swappedRef.current = swapped;
  const lastScorerRef = useRef(lastScorer);
  lastScorerRef.current = lastScorer;
  const undoStackRef = useRef(undoStack);
  undoStackRef.current = undoStack;
  const targetPointsRef = useRef(targetPoints);
  targetPointsRef.current = targetPoints;
  const deuceRef = useRef(deuce);
  deuceRef.current = deuce;
  const completedSetsRef = useRef(completedSets);
  completedSetsRef.current = completedSets;
  const bestOfRef = useRef(bestOf);
  bestOfRef.current = bestOf;
  const elapsedSecRef = useRef(elapsedSec);
  elapsedSecRef.current = elapsedSec;
  const nameARef = useRef(nameA);
  nameARef.current = nameA;
  const nameBRef = useRef(nameB);
  nameBRef.current = nameB;

  const detectorRef = useRef<BadmintonMotionDetector>(new BadmintonMotionDetector());
  const wakeLockRef = useRef<ScreenWakeLockController>(new ScreenWakeLockController());
  const undoSpeakTimerRef = useRef<number | null>(null);
  const autoDarkTimerRef = useRef<number | null>(null);
  const lastDarkTapRef = useRef<number>(0);
  const autoSavedMatchKeyRef = useRef<string | null>(null);
  const lastDiagUiUpdateRef = useRef<number>(0);

  // Sort drawn matches so active/upcoming ones appear at the top of the selector
  const selectableMatches = useMemo(() => {
    const rank: Record<MatchStatus, number> = { live: 0, scheduled: 1, completed: 2 };
    return [...state.matches].sort((a, b) => {
      if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
      return a.order - b.order;
    });
  }, [state.matches]);

  const linkedMatch: Match | null = useMemo(
    () => (linkedMatchId ? state.matches.find((m) => m.id === linkedMatchId) ?? null : null),
    [linkedMatchId, state.matches]
  );

  // Whether winning target points are already established by the drawn tournament match
  const linkedFormat = useMemo(() => {
    if (!linkedMatch) return null;
    return getEffectiveMatchFormat(linkedMatch, state);
  }, [linkedMatch, state]);

  const hasFixedMatchTarget = Boolean(linkedMatch && linkedFormat && linkedFormat.pointsPerSet > 0);

  // Compute current set & overall match status
  const currentSetWinner = useMemo(
    () => checkMotionWinner(scoreA, scoreB, targetPoints, deuce),
    [scoreA, scoreB, targetPoints, deuce]
  );

  const allSets: SetScore[] = useMemo(() => {
    const combined = [...completedSets];
    if (scoreA > 0 || scoreB > 0 || combined.length === 0) {
      combined.push({ a: scoreA, b: scoreB });
    }
    return combined;
  }, [completedSets, scoreA, scoreB]);

  const matchEval = useMemo(() => {
    if (bestOf === 1) {
      return {
        setsWonA: currentSetWinner === 'A' ? 1 : 0,
        setsWonB: currentSetWinner === 'B' ? 1 : 0,
        overallWinner: currentSetWinner,
      };
    }
    const setsNeeded = Math.floor(bestOf / 2) + 1;
    let wonA = 0;
    let wonB = 0;
    for (const s of completedSets) {
      const w = checkMotionWinner(s.a, s.b, targetPoints, deuce);
      if (w === 'A') wonA++;
      else if (w === 'B') wonB++;
    }
    if (currentSetWinner === 'A') wonA++;
    else if (currentSetWinner === 'B') wonB++;
    const overallWinner: TeamId | null =
      wonA >= setsNeeded ? 'A' : wonB >= setsNeeded ? 'B' : null;
    return {
      setsWonA: wonA,
      setsWonB: wonB,
      overallWinner,
    };
  }, [bestOf, completedSets, currentSetWinner, deuce, targetPoints]);

  const isSetEnded = currentSetWinner !== null;
  const isMatchEnded = matchEval.overallWinner !== null;
  const isMatchEndedRef = useRef(isMatchEnded);
  isMatchEndedRef.current = isMatchEnded;
  const isSetEndedRef = useRef(isSetEnded);
  isSetEndedRef.current = isSetEnded;

  const clearUndoSpeakTimer = useCallback(() => {
    if (undoSpeakTimerRef.current !== null) {
      window.clearTimeout(undoSpeakTimerRef.current);
      undoSpeakTimerRef.current = null;
    }
  }, []);

  // Persist motion settings whenever updated
  useEffect(() => {
    saveMotionSettings(settings);
  }, [settings]);

  // Listen for browser speech synthesis voices loading asynchronously
  useEffect(() => {
    const refreshVoices = () => setViVoices(listVietnameseVoices());
    refreshVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.addEventListener?.('voiceschanged', refreshVoices);
      return () => {
        window.speechSynthesis.removeEventListener?.('voiceschanged', refreshVoices);
      };
    }
  }, []);

  // Load match data whenever user picks a drawn tournament match or opens from MatchCard
  const loadMatchIntoBoard = useCallback(
    (match: Match | null) => {
      clearUndoSpeakTimer();
      cancelMotionSpeech();
      autoSavedMatchKeyRef.current = null;
      setFeedbackMsg(null);
      setUndoStack([]);
      setSwapped(false);
      setLastScorer(null);
      setElapsedSec(0);
      setTimerRunning(false);

      if (!match) {
        setNameA('Bên Trái');
        setNameB('Bên Phải');
        setBestOf(1);
        setTargetPoints(21);
        setDeuce(true);
        setCompletedSets([]);
        setScoreA(0);
        setScoreB(0);
        return;
      }

      const fmt = getEffectiveMatchFormat(match, state);
      setNameA(match.pairAName);
      setNameB(match.pairBName);
      setBestOf(fmt.bestOf);
      setTargetPoints(fmt.pointsPerSet);
      setDeuce(true);

      const existingSets = Array.isArray(match.sets) ? match.sets : [];
      if (existingSets.length === 0) {
        setCompletedSets([]);
        setScoreA(0);
        setScoreB(0);
      } else {
        const finished: SetScore[] = [];
        let activeSet: SetScore = { a: 0, b: 0 };
        let foundActive = false;
        for (const s of existingSets) {
          if (!foundActive && isSetFinished(s, fmt.pointsPerSet) !== null && finished.length < fmt.bestOf - 1) {
            finished.push({ a: s.a, b: s.b });
          } else if (!foundActive) {
            activeSet = { a: s.a, b: s.b };
            foundActive = true;
          }
        }
        if (!foundActive && finished.length > 0) {
          const last = finished.pop()!;
          activeSet = last;
        }
        setCompletedSets(finished);
        setScoreA(activeSet.a);
        setScoreB(activeSet.b);
      }
    },
    [clearUndoSpeakTimer, state]
  );

  // Sync incoming initialMatchId when launched from a MatchCard
  useEffect(() => {
    if (initialMatchId) {
      setLinkedMatchId(initialMatchId);
      const found = state.matches.find((m) => m.id === initialMatchId) ?? null;
      loadMatchIntoBoard(found);
      setSubTab('board');
      onClearInitialMatch?.();
    }
  }, [initialMatchId, loadMatchIntoBoard, onClearInitialMatch, state.matches]);

  // Match clock ticking every second while playing
  useEffect(() => {
    if (!timerRunning || isMatchEnded) return;
    const id = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning, isMatchEnded]);

  // Clear temporary feedback banner after 4.5s
  useEffect(() => {
    if (!feedbackMsg) return;
    const t = window.setTimeout(() => setFeedbackMsg(null), 4500);
    return () => window.clearTimeout(t);
  }, [feedbackMsg]);

  // Save record to localStorage + sync to drawn tournament match if linked & Admin
  const persistCurrentMatch = useCallback(
    async (opts?: {
      auto?: boolean;
      overrideScoreA?: number;
      overrideScoreB?: number;
      overrideCompletedSets?: SetScore[];
    }) => {
      const a = opts?.overrideScoreA ?? scoreARef.current;
      const b = opts?.overrideScoreB ?? scoreBRef.current;
      const doneSets = opts?.overrideCompletedSets ?? completedSetsRef.current;
      const curSwapped = swappedRef.current;
      const curTarget = targetPointsRef.current;
      const curDeuce = deuceRef.current;
      const curBestOf = bestOfRef.current;
      const curNameA = nameARef.current;
      const curNameB = nameBRef.current;
      const duration = elapsedSecRef.current;

      const finalSets: SetScore[] = [...doneSets];
      if (a > 0 || b > 0 || finalSets.length === 0) {
        finalSets.push({ a, b });
      }

      // Compute winner across sets or current score
      let wonA = 0;
      let wonB = 0;
      for (const s of finalSets) {
        const w = checkMotionWinner(s.a, s.b, curTarget, curDeuce);
        if (w === 'A') wonA++;
        else if (w === 'B') wonB++;
      }
      const setsNeeded = Math.floor(curBestOf / 2) + 1;
      const overallWinnerTeam: TeamId | null =
        curBestOf === 1
          ? checkMotionWinner(a, b, curTarget, curDeuce)
          : wonA >= setsNeeded
            ? 'A'
            : wonB >= setsNeeded
              ? 'B'
              : null;

      // Displayed Left / Right snapshot
      const leftName = curSwapped ? curNameB : curNameA;
      const rightName = curSwapped ? curNameA : curNameB;
      const leftScore = curSwapped ? b : a;
      const rightScore = curSwapped ? a : b;

      let winnerSide: 'left' | 'right' | 'draw' = 'draw';
      let winnerName = 'Hòa';
      if (overallWinnerTeam === 'A') {
        winnerSide = curSwapped ? 'right' : 'left';
        winnerName = curNameA;
      } else if (overallWinnerTeam === 'B') {
        winnerSide = curSwapped ? 'left' : 'right';
        winnerName = curNameB;
      } else if (leftScore > rightScore) {
        winnerSide = 'left';
        winnerName = leftName;
      } else if (rightScore > leftScore) {
        winnerSide = 'right';
        winnerName = rightName;
      }

      const activeMatch = linkedMatchId
        ? state.matches.find((m) => m.id === linkedMatchId) ?? null
        : null;

      let syncedToTournament = false;
      if (activeMatch && isAdmin) {
        setSavingToTournament(true);
        try {
          const nextStatus: MatchStatus = overallWinnerTeam ? 'completed' : 'live';
          await onSaveTournamentScore(activeMatch.id, {
            sets: finalSets,
            court: activeMatch.court,
            status: nextStatus,
            bestOf: curBestOf,
            pointsPerSet: curTarget,
          });
          syncedToTournament = true;
        } catch (err) {
          setFeedbackMsg({
            type: 'warn',
            text:
              err instanceof Error
                ? `Đã lưu lịch sử máy, nhưng chưa đồng bộ bảng giải: ${err.message}`
                : 'Đã lưu lịch sử máy, nhưng chưa đồng bộ được lên bảng giải.',
          });
        } finally {
          setSavingToTournament(false);
        }
      }

      const record: MotionHistoryRecord = {
        id: `mh_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        savedAt: new Date().toISOString(),
        durationSec: duration,
        targetPoints: curTarget,
        deuce: curDeuce,
        leftName,
        rightName,
        leftScore,
        rightScore,
        winnerSide,
        winnerName,
        matchId: activeMatch?.id,
        matchLabel: activeMatch
          ? `${CATEGORY_SHORT[activeMatch.category]} · ${activeMatch.stageLabel} · Sân ${activeMatch.court}`
          : undefined,
        sets: finalSets,
        syncedToTournament,
      };

      setHistory((prev) => {
        const next = [record, ...prev].slice(0, 80);
        saveMotionHistory(next);
        return next;
      });

      if (syncedToTournament) {
        setFeedbackMsg({
          type: 'ok',
          text: 'Đã lưu lịch sử & cập nhật trực tiếp vào bảng kết quả giải đấu!',
        });
      } else if (activeMatch && !isAdmin) {
        setFeedbackMsg({
          type: 'warn',
          text: 'Đã lưu lịch sử máy. Đăng nhập Quản trị để cập nhật vào bảng kết quả giải.',
        });
      } else if (!opts?.auto) {
        setFeedbackMsg({
          type: 'ok',
          text: 'Đã lưu trận đấu vào lịch sử thiết bị.',
        });
      }
    },
    [isAdmin, linkedMatchId, onSaveTournamentScore, state.matches]
  );

  // Award +1 to a visual court side ('left' | 'right')
  const awardPointToSide = useCallback(
    (side: CourtSide, peak?: number) => {
      if (isSetEndedRef.current || isMatchEndedRef.current) return;
      clearUndoSpeakTimer();
      motionAudio.unlock();

      const curSwapped = swappedRef.current;
      const scoringTeam: TeamId =
        side === 'left' ? (curSwapped ? 'B' : 'A') : curSwapped ? 'A' : 'B';

      const prevA = scoreARef.current;
      const prevB = scoreBRef.current;
      const nextA = scoringTeam === 'A' ? prevA + 1 : prevA;
      const nextB = scoringTeam === 'B' ? prevB + 1 : prevB;

      setUndoStack((prev) => [
        ...prev.slice(-49),
        { scoreA: prevA, scoreB: prevB, swapped: curSwapped, lastScorer: lastScorerRef.current },
      ]);
      setScoreA(nextA);
      setScoreB(nextB);
      setLastScorer(scoringTeam);
      setTimerRunning(true);

      setFlashSide(side);
      window.setTimeout(() => setFlashSide((cur) => (cur === side ? null : cur)), 260);
      if (typeof peak === 'number') {
        setDiag((prev) => ({ ...prev, lastPeak: peak }));
      }

      const curTarget = targetPointsRef.current;
      const curDeuce = deuceRef.current;
      const setWinner = checkMotionWinner(nextA, nextB, curTarget, curDeuce);

      if (setWinner) {
        const winPts = setWinner === 'A' ? nextA : nextB;
        const losePts = setWinner === 'A' ? nextB : nextA;

        // Check if overall match finished
        const doneSets = completedSetsRef.current;
        const curBestOf = bestOfRef.current;
        let wonA = 0;
        let wonB = 0;
        for (const s of doneSets) {
          const w = checkMotionWinner(s.a, s.b, curTarget, curDeuce);
          if (w === 'A') wonA++;
          else if (w === 'B') wonB++;
        }
        if (setWinner === 'A') wonA++;
        else wonB++;
        const setsNeeded = Math.floor(curBestOf / 2) + 1;
        const matchDone = curBestOf === 1 || wonA >= setsNeeded || wonB >= setsNeeded;

        motionAudio.playVictoryFanfare(settingsRef.current.volume);
        if (matchDone) {
          speakMotionText(
            `Kết thúc trận đấu! ${winPts}, ${losePts}`,
            settingsRef.current
          );
          // Release Wake Lock on match completion per requirement #6
          void wakeLockRef.current.release().then(() => setWakeLockActive(false));
          setDarkMode(false);
          const saveKey = `${linkedMatchId || 'free'}:${doneSets.length}:${nextA}-${nextB}`;
          if (autoSavedMatchKeyRef.current !== saveKey) {
            autoSavedMatchKeyRef.current = saveKey;
            void persistCurrentMatch({
              auto: true,
              overrideScoreA: nextA,
              overrideScoreB: nextB,
              overrideCompletedSets: doneSets,
            });
          }
        } else {
          speakMotionText(
            `Kết thúc ván ${doneSets.length + 1}! ${winPts}, ${losePts}`,
            settingsRef.current
          );
        }
      } else {
        motionAudio.playScoreTick(settingsRef.current.volume);
        const scorerScore = scoringTeam === 'A' ? nextA : nextB;
        const otherScore = scoringTeam === 'A' ? nextB : nextA;
        speakMotionText(
          formatConciseScoreSpeech(scorerScore, otherScore),
          settingsRef.current
        );
      }
    },
    [clearUndoSpeakTimer, linkedMatchId, persistCurrentMatch]
  );

  // Minus 1 button: NEVER triggers "Tỉ số hiện tại là..."
  const decrementSide = useCallback(
    (side: CourtSide) => {
      clearUndoSpeakTimer();
      cancelMotionSpeech();
      motionAudio.unlock();

      const curSwapped = swappedRef.current;
      const targetTeam: TeamId =
        side === 'left' ? (curSwapped ? 'B' : 'A') : curSwapped ? 'A' : 'B';

      const prevA = scoreARef.current;
      const prevB = scoreBRef.current;
      if (targetTeam === 'A' && prevA <= 0) return;
      if (targetTeam === 'B' && prevB <= 0) return;

      setUndoStack((prev) => [
        ...prev.slice(-49),
        { scoreA: prevA, scoreB: prevB, swapped: curSwapped, lastScorer: lastScorerRef.current },
      ]);
      if (targetTeam === 'A') setScoreA(prevA - 1);
      else setScoreB(prevB - 1);
      motionAudio.playMinusTick(settingsRef.current.volume);
    },
    [clearUndoSpeakTimer]
  );

  // Undo (quick flip or Undo button):
  // - Cancel speech immediately
  // - If undoStack empty -> do nothing
  // - Play ONLY 1 single beep (never say "Hoàn tác")
  // - Only if no score change in the next 2 seconds, speak "Tỉ số hiện tại là {tỉ số}"
  const performUndo = useCallback(() => {
    cancelMotionSpeech();
    clearUndoSpeakTimer();

    const stack = undoStackRef.current;
    if (stack.length === 0) return;

    const previous = stack[stack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setScoreA(previous.scoreA);
    setScoreB(previous.scoreB);
    setSwapped(previous.swapped);
    setLastScorer(previous.lastScorer);
    autoSavedMatchKeyRef.current = null;

    motionAudio.unlock();
    motionAudio.playUndoBeep(settingsRef.current.volume);

    const restoredA = previous.scoreA;
    const restoredB = previous.scoreB;
    const restoredSwapped = previous.swapped;
    const restoredScorer = previous.lastScorer;

    undoSpeakTimerRef.current = window.setTimeout(() => {
      undoSpeakTimerRef.current = null;
      let scorePhrase: string;
      if (restoredA === restoredB) {
        scorePhrase = `${restoredA} đều`;
      } else if (restoredScorer === 'A') {
        scorePhrase = `${restoredA}, ${restoredB}`;
      } else if (restoredScorer === 'B') {
        scorePhrase = `${restoredB}, ${restoredA}`;
      } else {
        const leftPts = restoredSwapped ? restoredB : restoredA;
        const rightPts = restoredSwapped ? restoredA : restoredB;
        scorePhrase = `${leftPts}, ${rightPts}`;
      }
      speakMotionText(`Tỉ số hiện tại là ${scorePhrase}`, settingsRef.current);
    }, 2000);
  }, [clearUndoSpeakTimer]);

  // Swap court sides (2s face-down hold or Swap button)
  const performSwapSides = useCallback(() => {
    clearUndoSpeakTimer();
    cancelMotionSpeech();
    motionAudio.unlock();

    setSwapped((prev) => !prev);
    motionAudio.playSwapBell(settingsRef.current.volume);
    speakMotionText('Đổi sân', settingsRef.current);
  }, [clearUndoSpeakTimer]);

  // Advance to next set in multi-set match (BO3 / BO5)
  const handleStartNextSet = useCallback(() => {
    if (!currentSetWinner || isMatchEnded) return;
    clearUndoSpeakTimer();
    cancelMotionSpeech();
    setCompletedSets((prev) => [...prev, { a: scoreA, b: scoreB }]);
    setScoreA(0);
    setScoreB(0);
    setUndoStack([]);
    setLastScorer(null);
    setSwapped((prev) => !prev);
  }, [clearUndoSpeakTimer, currentSetWinner, isMatchEnded, scoreA, scoreB]);

  // Reset current board
  const handleResetMatch = useCallback(() => {
    clearUndoSpeakTimer();
    cancelMotionSpeech();
    autoSavedMatchKeyRef.current = null;
    setCompletedSets([]);
    setScoreA(0);
    setScoreB(0);
    setSwapped(false);
    setLastScorer(null);
    setUndoStack([]);
    setElapsedSec(0);
    setTimerRunning(false);
    setFeedbackMsg(null);
  }, [clearUndoSpeakTimer]);

  // Toggle motion sensor (with iOS DeviceMotionEvent.requestPermission inside click!)
  const handleToggleSensor = useCallback(async () => {
    motionAudio.unlock();
    if (sensorEnabled) {
      setSensorEnabled(false);
      setZeroSignalWarning(false);
      setSensorError(null);
      setDarkMode(false);
      detectorRef.current.reset();
      motionAudio.stopSilentKeepAlive();
      await wakeLockRef.current.release();
      setWakeLockActive(false);
      return;
    }

    setSensorError(null);
    const perm = await requestDeviceMotionPermission();
    if (!perm.ok) {
      setSensorError(perm.error ?? 'Không thể kích hoạt cảm biến chuyển động.');
      return;
    }

    detectorRef.current.reset();
    setDiag(detectorRef.current.getDiagnostics());
    setZeroSignalWarning(false);
    setSensorEnabled(true);
    motionAudio.startSilentKeepAlive();
    const locked = await wakeLockRef.current.request();
    setWakeLockActive(locked);
  }, [sensorEnabled]);

  // Bind DeviceMotionEvent listener + 2.5s zero-signal check while sensorEnabled
  useEffect(() => {
    if (!sensorEnabled) return;

    const handleMotion = (evt: DeviceMotionEvent) => {
      const snap = detectorRef.current.processEvent(
        evt,
        settingsRef.current,
        isSetEndedRef.current || isMatchEndedRef.current,
        {
          onSwingScore: (side, peak) => awardPointToSide(side, peak),
          onFlipUndo: () => performUndo(),
          onHoldSwap: () => performSwapSides(),
        }
      );

      if (snap.signalCount > 0) {
        setZeroSignalWarning(false);
      }

      // Throttle UI diagnostics repaint to ~15fps so mobile stays smooth
      const now = performance.now();
      if (now - lastDiagUiUpdateRef.current >= 66) {
        lastDiagUiUpdateRef.current = now;
        setDiag({ ...snap });
      }
    };

    window.addEventListener('devicemotion', handleMotion);

    const zeroTimer = window.setTimeout(() => {
      if (detectorRef.current.getDiagnostics().signalCount === 0) {
        setZeroSignalWarning(true);
      }
    }, 2500);

    return () => {
      window.removeEventListener('devicemotion', handleMotion);
      window.clearTimeout(zeroTimer);
    };
  }, [awardPointToSide, performSwapSides, performUndo, sensorEnabled]);

  // Screen Wake Lock periodic re-request (10s), visibilitychange, and pointerdown
  useEffect(() => {
    if (!sensorEnabled || isMatchEnded) {
      void wakeLockRef.current.release().then(() => setWakeLockActive(false));
      return;
    }

    const ensureWakeLock = () => {
      void wakeLockRef.current.request().then((ok) => setWakeLockActive(ok));
    };

    ensureWakeLock();
    const interval = window.setInterval(ensureWakeLock, 10_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        ensureWakeLock();
      }
    };
    const onPointer = () => ensureWakeLock();

    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pointerdown', onPointer, { passive: true });

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pointerdown', onPointer);
    };
  }, [sensorEnabled, isMatchEnded]);

  // Auto AMOLED dark mode after 15s inactivity when sensor is ON and autoDarkMode enabled
  useEffect(() => {
    const clearAutoDark = () => {
      if (autoDarkTimerRef.current !== null) {
        window.clearTimeout(autoDarkTimerRef.current);
        autoDarkTimerRef.current = null;
      }
    };

    if (!sensorEnabled || !settings.autoDarkMode || darkMode || isMatchEnded || subTab !== 'board') {
      clearAutoDark();
      return;
    }

    const scheduleAutoDark = () => {
      clearAutoDark();
      autoDarkTimerRef.current = window.setTimeout(() => {
        setDarkMode(true);
      }, 15_000);
    };

    scheduleAutoDark();
    window.addEventListener('pointerdown', scheduleAutoDark, { passive: true });
    window.addEventListener('keydown', scheduleAutoDark);

    return () => {
      clearAutoDark();
      window.removeEventListener('pointerdown', scheduleAutoDark);
      window.removeEventListener('keydown', scheduleAutoDark);
    };
  }, [darkMode, isMatchEnded, sensorEnabled, settings.autoDarkMode, subTab]);

  // Keyboard arrow keys ← / → for testing on desktop (disabled while editing text inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (subTab !== 'board') return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        awardPointToSide('left');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        awardPointToSide('right');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [awardPointToSide, subTab]);

  // Cleanup everything on unmount
  useEffect(() => {
    const detector = detectorRef.current;
    const wakeLock = wakeLockRef.current;
    return () => {
      clearUndoSpeakTimer();
      cancelMotionSpeech();
      detector.reset();
      motionAudio.stopSilentKeepAlive();
      void wakeLock.release();
    };
  }, [clearUndoSpeakTimer]);

  // Double-tap handler to exit AMOLED dark mode
  const handleDarkScreenTap = () => {
    const now = Date.now();
    if (now - lastDarkTapRef.current <= 350) {
      lastDarkTapRef.current = 0;
      setDarkMode(false);
      setDarkHintPulse(false);
    } else {
      lastDarkTapRef.current = now;
      setDarkHintPulse(true);
      window.setTimeout(() => setDarkHintPulse(false), 1200);
    }
  };

  // Visual Left / Right derived from swapped flag
  const leftTeam: TeamId = swapped ? 'B' : 'A';
  const rightTeam: TeamId = swapped ? 'A' : 'B';
  const leftName = swapped ? nameB : nameA;
  const rightName = swapped ? nameA : nameB;
  const leftScore = swapped ? scoreB : scoreA;
  const rightScore = swapped ? scoreA : scoreB;
  const leftSetsWon = swapped ? matchEval.setsWonB : matchEval.setsWonA;
  const rightSetsWon = swapped ? matchEval.setsWonA : matchEval.setsWonB;
  const leftIsWinner = matchEval.overallWinner === leftTeam || currentSetWinner === leftTeam;
  const rightIsWinner = matchEval.overallWinner === rightTeam || currentSetWinner === rightTeam;

  // Sensor visual bar math (-maxGauge .. +maxGauge)
  const maxGauge = Math.max(settings.threshold * 1.6, 12);
  const clampedAxis = Math.max(-maxGauge, Math.min(maxGauge, diag.axisValue));
  const barPercent = (Math.abs(clampedAxis) / maxGauge) * 50; // 0..50% from center
  const thresholdPercent = (settings.threshold / maxGauge) * 50;
  const barIsLeft = clampedAxis < 0;

  const updateSetting = <K extends keyof MotionSettings>(key: K, value: MotionSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  };

  const commitTeamRename = () => {
    const trimmed = editDraft.trim();
    if (trimmed && editingTeam) {
      if (editingTeam === 'A') setNameA(trimmed);
      else setNameB(trimmed);
    }
    setEditingTeam(null);
  };

  return (
    <div className="w-full">
      {/* Fullscreen AMOLED #000000 Dark Screen Overlay */}
      {darkMode && (
        <div
          onClick={handleDarkScreenTap}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'Escape' || e.key === ' ') {
              setDarkMode(false);
            }
          }}
          aria-label="Chế độ màn tối tiết kiệm pin AMOLED. Nhấn đúp để mở sáng."
          className="fixed inset-0 z-[80] bg-[#000000] text-white flex flex-col items-center justify-between py-10 px-6 select-none touch-manipulation"
        >
          <div className="text-center space-y-1">
            <p className="text-xs font-mono tabular-nums text-white/20">
              Mốc {targetPoints}đ · {formatDurationClock(elapsedSec)}
              {sensorEnabled ? ' · Cảm biến đang chạy' : ''}
            </p>
            {diag.faceDownState !== 'up' && (
              <p className="text-xs text-emerald-400/40 font-medium">
                {diag.faceDownState === 'swapped_hold'
                  ? 'Đã đổi sân'
                  : `Đang úp máy (${(diag.faceDownElapsedMs / 1000).toFixed(1)}s)`}
              </p>
            )}
          </div>

          <div className="w-full max-w-md grid grid-cols-2 gap-6 items-center text-center">
            <div>
              <p className="text-xs font-medium text-white/20 truncate px-2">{leftName}</p>
              <p className="font-mono font-black tabular-nums leading-none text-white/25 text-[clamp(4.5rem,22vw,8rem)] mt-2">
                {leftScore}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-white/20 truncate px-2">{rightName}</p>
              <p className="font-mono font-black tabular-nums leading-none text-white/25 text-[clamp(4.5rem,22vw,8rem)] mt-2">
                {rightScore}
              </p>
            </div>
          </div>

          <p
            className={`text-xs transition-opacity duration-200 ${
              darkHintPulse ? 'text-white/55' : 'text-white/20'
            }`}
          >
            Chế độ màn tối AMOLED (khóa chạm nhầm) · Nhấn đúp để mở sáng
          </p>
        </div>
      )}

      {/* ==================== TAB 1: BẢNG ĐIỂM (SINGLE-SCREEN FIT ON MOBILE) ==================== */}
      {subTab === 'board' && (
        <div className="h-[calc(100dvh-164px)] min-h-[470px] md:h-auto md:min-h-[600px] flex flex-col gap-2 select-none">
          {/* Row 1: Sub-tabs + Linked Drawn Match Selector */}
          <div className="flex items-center justify-between gap-2 shrink-0">
            <div className="inline-flex items-center p-0.5 bg-slate-200/80 rounded-xl shrink-0">
              {(
                [
                  ['board', 'Bảng điểm'],
                  ['settings', 'Cài đặt'],
                  ['history', `Lịch sử (${history.length})`],
                ] as Array<[SubTab, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSubTab(id)}
                  className={`min-h-[34px] px-2.5 sm:px-3.5 rounded-[10px] text-xs font-semibold whitespace-nowrap transition-colors ${
                    subTab === id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <select
              aria-label="Chọn trận đấu đã bốc thăm"
              value={linkedMatchId}
              onChange={(e) => {
                const nextId = e.target.value;
                setLinkedMatchId(nextId);
                const found = nextId
                  ? state.matches.find((m) => m.id === nextId) ?? null
                  : null;
                loadMatchIntoBoard(found);
              }}
              className="min-w-0 flex-1 max-w-[260px] h-[36px] px-2.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-800 truncate focus:border-[#0E7C5B] focus:outline-none"
            >
              <option value="">Trận tự do</option>
              {selectableMatches.map((m) => (
                <option key={m.id} value={m.id}>
                  S{m.court} · {m.pairAName} vs {m.pairBName}
                </option>
              ))}
            </select>
          </div>

          {/* Row 2: Status Bar (Target Points + Clock + Sensor / Speech / Dark Mode toggles) */}
          <div className="bg-white rounded-xl border border-slate-200/80 px-2.5 py-1.5 flex items-center justify-between gap-1.5 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              {hasFixedMatchTarget ? (
                <span className="font-mono text-xs font-bold tabular-nums text-[#0E7C5B] whitespace-nowrap">
                  Mốc {targetPoints}đ{bestOf > 1 ? ` · BO${bestOf}` : ''}
                </span>
              ) : (
                <div className="inline-flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg">
                  {TARGET_PRESETS.map((pts) => (
                    <button
                      key={pts}
                      type="button"
                      onClick={() => setTargetPoints(pts)}
                      className={`px-1.5 py-0.5 rounded-md font-mono text-[11px] font-bold tabular-nums transition-colors ${
                        targetPoints === pts
                          ? 'bg-[#0E7C5B] text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {pts}
                    </button>
                  ))}
                </div>
              )}

              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>

              <span className="inline-flex items-center gap-1 font-mono text-xs font-bold tabular-nums text-slate-700 whitespace-nowrap">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                {formatDurationClock(elapsedSec)}
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => void handleToggleSensor()}
                className={`min-h-[34px] px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1 whitespace-nowrap transition-colors ${
                  sensorEnabled
                    ? 'bg-[#0E7C5B] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
                title="Bật hoặc tắt cảm biến cử chỉ chuyển động"
              >
                <Activity className="w-3.5 h-3.5 shrink-0" />
                <span>{sensorEnabled ? 'Cảm biến' : 'Bật CB'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  motionAudio.unlock();
                  updateSetting('speechEnabled', !settings.speechEnabled);
                }}
                aria-label={settings.speechEnabled ? 'Tắt đọc điểm' : 'Bật đọc điểm'}
                title={settings.speechEnabled ? 'Đọc điểm: Đang bật' : 'Đọc điểm: Đang tắt'}
                className={`min-w-[34px] min-h-[34px] px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-colors ${
                  settings.speechEnabled
                    ? 'bg-emerald-50 text-[#0E7C5B] border border-emerald-200'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                {settings.speechEnabled ? (
                  <Volume2 className="w-4 h-4" />
                ) : (
                  <VolumeX className="w-4 h-4" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setDarkMode(true)}
                aria-label="Chế độ màn tối AMOLED"
                title="Màn tối tiết kiệm pin AMOLED"
                className="min-w-[34px] min-h-[34px] px-2 rounded-lg bg-slate-900 text-white hover:bg-slate-800 text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
              >
                <Moon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Màn tối</span>
              </button>
            </div>
          </div>

          {/* Row 3: Live Sensor Swing Gauge & Compact Diagnostics */}
          <div className="bg-white rounded-xl border border-slate-200/80 px-3 py-1.5 shrink-0 space-y-1">
            <div className="relative h-2.5 bg-slate-100 rounded-full overflow-hidden">
              {/* Center zero divider */}
              <div className="absolute left-1/2 top-0 bottom-0 w-px bg-slate-300 z-10" />
              {/* Left & Right threshold markers */}
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-amber-500/80 z-10"
                style={{ left: `${50 - thresholdPercent}%` }}
              />
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-amber-500/80 z-10"
                style={{ left: `${50 + thresholdPercent}%` }}
              />
              {/* Live directional fill */}
              {sensorEnabled && barPercent > 0.5 && (
                <div
                  className={`absolute top-0 bottom-0 transition-all duration-75 ${
                    Math.abs(diag.axisValue) >= settings.threshold
                      ? 'bg-[#0E7C5B]'
                      : 'bg-emerald-400/80'
                  }`}
                  style={
                    barIsLeft
                      ? { right: '50%', width: `${barPercent}%` }
                      : { left: '50%', width: `${barPercent}%` }
                  }
                />
              )}
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-600">
              <div className="flex items-center gap-2 truncate">
                <span>
                  Tín hiệu: <strong className="text-slate-900">{diag.signalCount}</strong>
                </span>
                <span>
                  X:{diag.x.toFixed(1)} Y:{diag.y.toFixed(1)} Z:{diag.z.toFixed(1)}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span>
                  Đỉnh:{' '}
                  <strong className="text-[#0E7C5B]">{diag.lastPeak.toFixed(1)}</strong>/{settings.threshold}
                </span>
                {wakeLockActive && (
                  <span className="text-emerald-700 font-sans font-semibold hidden sm:inline">
                    Giữ sáng
                  </span>
                )}
              </div>
            </div>

            {(sensorError || zeroSignalWarning) && (
              <div className="flex items-start gap-1.5 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1 leading-snug">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  {sensorError ??
                    'Sau 2,5 giây vẫn nhận 0 tín hiệu cảm biến. Cảm biến web chỉ chạy khi mở trực tiếp bằng HTTPS (không chạy trong iframe bị chặn hoặc file:// / content://).'}
                </span>
              </div>
            )}
          </div>

          {/* Feedback / Match Result Strip (only shown when active) */}
          {(isSetEnded || feedbackMsg) && (
            <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs">
              <div className="flex items-center gap-1.5 min-w-0 font-semibold text-emerald-900 truncate">
                <Check className="w-4 h-4 text-[#0E7C5B] shrink-0" />
                <span className="truncate">
                  {feedbackMsg
                    ? feedbackMsg.text
                    : isMatchEnded
                      ? `Kết thúc trận! ${matchEval.overallWinner === 'A' ? nameA : nameB} thắng (${scoreA}-${scoreB})`
                      : `Xong ván ${completedSets.length + 1} (${scoreA}-${scoreB})`}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {isSetEnded && !isMatchEnded && (
                  <button
                    type="button"
                    onClick={handleStartNextSet}
                    className="px-2.5 py-1 rounded-lg bg-[#0E7C5B] text-white font-semibold whitespace-nowrap"
                  >
                    Ván {completedSets.length + 2}
                  </button>
                )}
                {linkedMatch && !isAdmin && (
                  <button
                    type="button"
                    onClick={onOpenAdminLogin}
                    className="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-semibold flex items-center gap-1 whitespace-nowrap"
                  >
                    <Lock className="w-3 h-3" />
                    <span>Đăng nhập</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Row 4: MASSIVE High-Contrast 2-Side Court Scoreboard (fills available vertical height) */}
          <div className="flex-1 min-h-0 grid grid-cols-2 gap-2.5">
            {/* LEFT COURT SIDE */}
            <div
              role="button"
              tabIndex={0}
              onClick={() => awardPointToSide('left')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  awardPointToSide('left');
                }
              }}
              className={`relative rounded-2xl bg-[#064E3B] text-white p-3 sm:p-5 flex flex-col justify-between cursor-pointer active:scale-[0.985] transition-transform overflow-hidden ${
                flashSide === 'left' || leftIsWinner
                  ? 'ring-4 ring-emerald-300'
                  : 'ring-1 ring-emerald-800/40'
              }`}
            >
              {/* Side header & editable name */}
              <div className="flex items-start justify-between gap-1.5">
                <div className="min-w-0 flex-1">
                  {editingTeam === leftTeam ? (
                    <input
                      type="text"
                      value={editDraft}
                      autoFocus
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setEditDraft(e.target.value)}
                      onBlur={commitTeamRename}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitTeamRename();
                        if (e.key === 'Escape') setEditingTeam(null);
                      }}
                      className="w-full px-2 py-1 rounded-lg bg-white text-slate-900 text-xs font-bold focus:outline-none"
                    />
                  ) : (
                    <div className="flex items-center gap-1 min-w-0">
                      <span className="text-sm sm:text-lg font-extrabold leading-tight line-clamp-2">
                        {leftName}
                      </span>
                      {!linkedMatch && (
                        <button
                          type="button"
                          aria-label="Đổi tên bên trái"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingTeam(leftTeam);
                            setEditDraft(leftName);
                          }}
                          className="p-1 text-emerald-200/80 hover:text-white shrink-0"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                  {bestOf > 1 && (
                    <p className="font-mono text-xs font-bold text-emerald-200 tabular-nums mt-0.5">
                      Ván thắng: {leftSetsWon}
                    </p>
                  )}
                </div>
              </div>

              {/* Giant score digit */}
              <div className="flex-1 flex items-center justify-center">
                <span className="font-mono font-black tabular-nums leading-none tracking-tight text-[clamp(4.25rem,20vw,9rem)]">
                  {leftScore}
                </span>
              </div>

              {/* Bottom corner: gesture hint + minus button */}
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-medium text-emerald-200/80 truncate">
                  ← Trái · +1
                </span>
                <button
                  type="button"
                  aria-label={`Trừ 1 điểm ${leftName}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    decrementSide('left');
                  }}
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-white/15 hover:bg-white/25 active:bg-white/30 text-white font-mono font-bold text-xl flex items-center justify-center transition-colors"
                >
                  −
                </button>
              </div>
            </div>

            {/* RIGHT COURT SIDE */}
            <div
              role="button"
              tabIndex={0}
              onClick={() => awardPointToSide('right')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  awardPointToSide('right');
                }
              }}
              className={`relative rounded-2xl bg-slate-900 text-white p-3 sm:p-5 flex flex-col justify-between cursor-pointer active:scale-[0.985] transition-transform overflow-hidden ${
                flashSide === 'right' || rightIsWinner
                  ? 'ring-4 ring-amber-300'
                  : 'ring-1 ring-slate-700/60'
              }`}
            >
              {/* Side header & editable name */}
              <div className="flex items-start justify-between gap-1.5">
                <div className="min-w-0 flex-1">
                  {editingTeam === rightTeam ? (
                    <input
                      type="text"
                      value={editDraft}
                      autoFocus
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setEditDraft(e.target.value)}
                      onBlur={commitTeamRename}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitTeamRename();
                        if (e.key === 'Escape') setEditingTeam(null);
                      }}
                      className="w-full px-2 py-1 rounded-lg bg-white text-slate-900 text-xs font-bold focus:outline-none"
                    />
                  ) : (
                    <div className="flex items-center gap-1 min-w-0">
                      <span className="text-sm sm:text-lg font-extrabold leading-tight line-clamp-2">
                        {rightName}
                      </span>
                      {!linkedMatch && (
                        <button
                          type="button"
                          aria-label="Đổi tên bên phải"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingTeam(rightTeam);
                            setEditDraft(rightName);
                          }}
                          className="p-1 text-slate-300/80 hover:text-white shrink-0"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                  {bestOf > 1 && (
                    <p className="font-mono text-xs font-bold text-slate-300 tabular-nums mt-0.5">
                      Ván thắng: {rightSetsWon}
                    </p>
                  )}
                </div>
              </div>

              {/* Giant score digit */}
              <div className="flex-1 flex items-center justify-center">
                <span className="font-mono font-black tabular-nums leading-none tracking-tight text-[clamp(4.25rem,20vw,9rem)]">
                  {rightScore}
                </span>
              </div>

              {/* Bottom corner: minus button + gesture hint */}
              <div className="flex items-center justify-between gap-1">
                <button
                  type="button"
                  aria-label={`Trừ 1 điểm ${rightName}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    decrementSide('right');
                  }}
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-white/15 hover:bg-white/25 active:bg-white/30 text-white font-mono font-bold text-xl flex items-center justify-center transition-colors"
                >
                  −
                </button>
                <span className="text-[11px] font-medium text-slate-300/80 truncate">
                  +1 · Phải →
                </span>
              </div>
            </div>
          </div>

          {/* Row 5: Primary Court Action Bar (positioned cleanly above bottom Netlify badge) */}
          <div className="grid grid-cols-4 gap-1.5 shrink-0">
            <button
              type="button"
              disabled={undoStack.length === 0}
              onClick={performUndo}
              className="min-h-[44px] px-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 disabled:opacity-40 text-xs font-semibold flex items-center justify-center gap-1 whitespace-nowrap transition-colors"
            >
              <Undo2 className="w-4 h-4 shrink-0" />
              <span>Hoàn tác</span>
            </button>

            <button
              type="button"
              onClick={performSwapSides}
              className="min-h-[44px] px-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center justify-center gap-1 whitespace-nowrap transition-colors"
            >
              <ArrowLeftRight className="w-4 h-4 shrink-0" />
              <span>Đổi sân</span>
            </button>

            <button
              type="button"
              disabled={savingToTournament}
              onClick={() => void persistCurrentMatch({ auto: false })}
              className="min-h-[44px] px-2 rounded-xl bg-[#0E7C5B] hover:bg-[#0B664A] text-white disabled:opacity-60 text-xs font-semibold flex items-center justify-center gap-1 whitespace-nowrap transition-colors"
            >
              <Save className="w-4 h-4 shrink-0" />
              <span>{savingToTournament ? 'Đang lưu...' : 'Lưu trận'}</span>
            </button>

            <button
              type="button"
              onClick={handleResetMatch}
              className="min-h-[44px] px-2 rounded-xl bg-white border border-slate-200 hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700 text-slate-700 text-xs font-semibold flex items-center justify-center gap-1 whitespace-nowrap transition-colors"
            >
              <RotateCcw className="w-4 h-4 shrink-0" />
              <span>Đặt lại</span>
            </button>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: CÀI ĐẶT ==================== */}
      {subTab === 'settings' && (
        <div className="space-y-4 pb-24">
          {/* Sub-tab header */}
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center p-0.5 bg-slate-200/80 rounded-xl">
              {(
                [
                  ['board', 'Bảng điểm'],
                  ['settings', 'Cài đặt'],
                  ['history', `Lịch sử (${history.length})`],
                ] as Array<[SubTab, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSubTab(id)}
                  className={`min-h-[34px] px-3 rounded-[10px] text-xs font-semibold whitespace-nowrap transition-colors ${
                    subTab === id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Section A: Match Rules & Team Names */}
            <section className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Settings2 className="w-4 h-4 text-[#0E7C5B]" />
                <h2 className="text-sm font-bold text-slate-900">Luật tính điểm & Hai bên</h2>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  Gắn với trận đấu đã bốc thăm
                </label>
                <select
                  value={linkedMatchId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setLinkedMatchId(nextId);
                    const found = nextId
                      ? state.matches.find((m) => m.id === nextId) ?? null
                      : null;
                    loadMatchIntoBoard(found);
                  }}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-800 focus:border-[#0E7C5B] focus:outline-none"
                >
                  <option value="">Trận tự do (tự đặt mốc điểm & tên đội)</option>
                  {selectableMatches.map((m) => (
                    <option key={m.id} value={m.id}>
                      Sân {m.court} · {CATEGORY_SHORT[m.category]} · {m.pairAName} vs {m.pairBName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-medium text-slate-600">Mốc điểm thắng</span>
                  {hasFixedMatchTarget && (
                    <span className="text-xs font-semibold text-[#0E7C5B]">
                      Theo thể thức trận giải ({targetPoints} điểm)
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {TARGET_PRESETS.map((pts) => (
                    <button
                      key={pts}
                      type="button"
                      disabled={hasFixedMatchTarget}
                      onClick={() => setTargetPoints(pts)}
                      className={`min-h-[42px] rounded-xl font-mono text-sm font-bold tabular-nums border transition-colors ${
                        targetPoints === pts
                          ? 'bg-[#0E7C5B] text-white border-[#0E7C5B]'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      } disabled:opacity-60`}
                    >
                      {pts} điểm
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                <div>
                  <p className="text-sm font-semibold text-slate-800">
                    Thắng cách biệt 2 điểm (Deuce)
                  </p>
                  <p className="text-xs text-slate-500">
                    Khi hòa sát nút, cần hơn 2 điểm để thắng ván (chạm mốc trần nếu kéo dài).
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={deuce}
                  onChange={(e) => setDeuce(e.target.checked)}
                  className="w-5 h-5 accent-[#0E7C5B] shrink-0"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Tên bên A (mặc định Trái)
                  </label>
                  <input
                    type="text"
                    value={nameA}
                    onChange={(e) => setNameA(e.target.value)}
                    maxLength={50}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm text-slate-900 focus:border-[#0E7C5B] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Tên bên B (mặc định Phải)
                  </label>
                  <input
                    type="text"
                    value={nameB}
                    onChange={(e) => setNameB(e.target.value)}
                    maxLength={50}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm text-slate-900 focus:border-[#0E7C5B] focus:outline-none"
                  />
                </div>
              </div>
            </section>

            {/* Section B: Sensor Axis, Sensitivity & Gesture Toggles + Simulators */}
            <section className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-[#0E7C5B]" />
                <h2 className="text-sm font-bold text-slate-900">
                  Cảm biến chuyển động & Cử chỉ
                </h2>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <span className="block text-xs font-medium text-slate-600 mb-1.5">
                    Trục cảm biến vung
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['x', 'y', 'z'] as SensorAxis[]).map((ax) => (
                      <button
                        key={ax}
                        type="button"
                        onClick={() => updateSetting('axis', ax)}
                        className={`min-h-[40px] rounded-xl font-mono text-sm font-bold uppercase border transition-colors ${
                          settings.axis === ax
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {ax}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-medium text-slate-600">Độ nhạy lực vung</span>
                    <span className="font-mono font-bold text-[#0E7C5B] tabular-nums">
                      {settings.threshold.toFixed(1)} m/s²
                    </span>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={18}
                    step={0.5}
                    value={settings.threshold}
                    onChange={(e) => updateSetting('threshold', Number(e.target.value))}
                    className="w-full accent-[#0E7C5B] mt-2"
                  />
                </div>
              </div>

              <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                <span className="text-sm font-medium text-slate-800">
                  Đảo chiều vung Trái ↔ Phải
                </span>
                <input
                  type="checkbox"
                  checked={settings.invertLeftRight}
                  onChange={(e) => updateSetting('invertLeftRight', e.target.checked)}
                  className="w-5 h-5 accent-[#0E7C5B]"
                />
              </label>

              <div className="border-t border-slate-100 pt-3 space-y-3">
                {/* Gesture 1: Swing +1 */}
                <div className="space-y-2">
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <div>
                      <p className="text-sm font-semibold text-slate-800">
                        Vung mạnh Trái / Phải (+1 điểm)
                      </p>
                      <p className="text-xs text-slate-500">
                        Trễ xác nhận 180ms chống nhầm khi lật máy · Cooldown 1,2s.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.gestureSwingEnabled}
                      onChange={(e) => updateSetting('gestureSwingEnabled', e.target.checked)}
                      className="w-5 h-5 accent-[#0E7C5B] shrink-0"
                    />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => awardPointToSide('left', settings.threshold + 1.5)}
                      className="min-h-[36px] px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700"
                    >
                      Giả lập vung Trái (+1)
                    </button>
                    <button
                      type="button"
                      onClick={() => awardPointToSide('right', settings.threshold + 1.5)}
                      className="min-h-[36px] px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700"
                    >
                      Giả lập vung Phải (+1)
                    </button>
                  </div>
                </div>

                {/* Gesture 2: Quick Flip Undo */}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <label className="flex items-start gap-2.5 cursor-pointer flex-1 min-w-0">
                    <input
                      type="checkbox"
                      checked={settings.gestureUndoEnabled}
                      onChange={(e) => updateSetting('gestureUndoEnabled', e.target.checked)}
                      className="w-5 h-5 accent-[#0E7C5B] mt-0.5 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-800">
                        Lật úp nhanh hoàn tác (Undo)
                      </p>
                      <p className="text-xs text-slate-500">
                        Úp màn hình (gz &lt; -7,5 giữ ≥ 120ms) rồi ngửa lại trong 0,22 – 1,2s.
                      </p>
                    </div>
                  </label>
                  <button
                    type="button"
                    onClick={performUndo}
                    className="min-h-[36px] px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0"
                  >
                    Giả lập
                  </button>
                </div>

                {/* Gesture 3: Hold 2s Swap */}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <label className="flex items-start gap-2.5 cursor-pointer flex-1 min-w-0">
                    <input
                      type="checkbox"
                      checked={settings.gestureSwapEnabled}
                      onChange={(e) => updateSetting('gestureSwapEnabled', e.target.checked)}
                      className="w-5 h-5 accent-[#0E7C5B] mt-0.5 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-800">
                        Úp giữ ≥ 2 giây để đổi sân
                      </p>
                      <p className="text-xs text-slate-500">
                        Phát chuông & đọc &ldquo;Đổi sân&rdquo;, khóa vung cộng điểm 0,85s sau khi ngửa.
                      </p>
                    </div>
                  </label>
                  <button
                    type="button"
                    onClick={performSwapSides}
                    className="min-h-[36px] px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0"
                  >
                    Giả lập
                  </button>
                </div>
              </div>
            </section>

            {/* Section C: Vietnamese Speech Synthesis Settings */}
            <section className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Volume2 className="w-4 h-4 text-[#0E7C5B]" />
                  <h2 className="text-sm font-bold text-slate-900">
                    Âm thanh & Giọng đọc Tiếng Việt
                  </h2>
                </div>
                <input
                  type="checkbox"
                  aria-label="Bật giọng đọc"
                  checked={settings.speechEnabled}
                  onChange={(e) => updateSetting('speechEnabled', e.target.checked)}
                  className="w-5 h-5 accent-[#0E7C5B]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-medium text-slate-600">Âm lượng</span>
                    <span className="font-mono font-bold text-[#0E7C5B] tabular-nums">
                      {Math.round(settings.volume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.volume}
                    onChange={(e) => updateSetting('volume', Number(e.target.value))}
                    className="w-full accent-[#0E7C5B]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-medium text-slate-600">Tốc độ đọc</span>
                    <span className="font-mono font-bold text-[#0E7C5B] tabular-nums">
                      {settings.rate.toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.6}
                    max={1.4}
                    step={0.05}
                    value={settings.rate}
                    onChange={(e) => updateSetting('rate', Number(e.target.value))}
                    className="w-full accent-[#0E7C5B]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <span className="block text-xs font-medium text-slate-600 mb-1.5">Giọng đọc</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        ['female', 'Giọng nữ'],
                        ['male', 'Giọng nam'],
                      ] as Array<[VoiceGender, string]>
                    ).map(([g, label]) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => updateSetting('voiceGender', g)}
                        className={`min-h-[38px] rounded-xl text-xs font-semibold border transition-colors ${
                          settings.voiceGender === g
                            ? 'bg-[#0E7C5B] text-white border-[#0E7C5B]'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-medium text-slate-600 mb-1.5">Vùng miền</span>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        ['north', 'Bắc'],
                        ['central', 'Trung'],
                        ['south', 'Nam'],
                      ] as Array<[VoiceRegion, string]>
                    ).map(([r, label]) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => updateSetting('voiceRegion', r)}
                        className={`min-h-[38px] rounded-xl text-xs font-semibold border transition-colors ${
                          settings.voiceRegion === r
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  Giọng Tiếng Việt cài sẵn trên thiết bị ({viVoices.length})
                </label>
                <select
                  value={settings.selectedVoiceUri}
                  onChange={(e) => updateSetting('selectedVoiceUri', e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs text-slate-800 focus:border-[#0E7C5B] focus:outline-none"
                >
                  <option value="">
                    Tự động chọn & tự chỉnh cao độ / tốc độ theo giới tính, vùng miền
                  </option>
                  {viVoices.map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={() => {
                  motionAudio.unlock();
                  speakMotionText('12, 9', { ...settings, speechEnabled: true });
                }}
                className="min-h-[42px] px-4 rounded-xl bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-[#0E7C5B] text-xs font-bold flex items-center gap-2 transition-colors"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Thử đọc điểm mẫu (&ldquo;12, 9&rdquo;)</span>
              </button>
            </section>

            {/* Section D: Power Saving & Wake Lock */}
            <section className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-[#0E7C5B]" />
                <h2 className="text-sm font-bold text-slate-900">
                  Giữ cảm biến & Tiết kiệm pin
                </h2>
              </div>

              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <p className="text-sm font-semibold text-slate-800">
                    Tự động chuyển Màn tối AMOLED sau 15 giây
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Khi đang bật cảm biến và không chạm màn hình trong 15 giây, tự chuyển sang nền đen
                    #000000 tiết kiệm pin và khóa chạm nhầm. Nhấn đúp để mở sáng lại.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.autoDarkMode}
                  onChange={(e) => updateSetting('autoDarkMode', e.target.checked)}
                  className="w-5 h-5 accent-[#0E7C5B] mt-0.5 shrink-0"
                />
              </label>

              <div className="pt-2 border-t border-slate-100 text-xs text-slate-600 space-y-1.5 leading-relaxed">
                <p>
                  <strong className="text-slate-800">Screen Wake Lock:</strong> Tự động giữ màn hình
                  luôn thức khi bật cảm biến (tự gia hạn mỗi 10 giây, khi quay lại tab hoặc khi chạm
                  màn hình; tự nhả khóa khi hết trận).
                </p>
                <p>
                  <strong className="text-slate-800">Giữ kênh âm thanh:</strong> Duy trì luồng âm
                  thanh im lặng nền để trình duyệt di động không tạm dừng giọng đọc điểm.
                </p>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* ==================== TAB 3: LỊCH SỬ ==================== */}
      {subTab === 'history' && (
        <div className="space-y-4 pb-24">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center p-0.5 bg-slate-200/80 rounded-xl">
              {(
                [
                  ['board', 'Bảng điểm'],
                  ['settings', 'Cài đặt'],
                  ['history', `Lịch sử (${history.length})`],
                ] as Array<[SubTab, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSubTab(id)}
                  className={`min-h-[34px] px-3 rounded-[10px] text-xs font-semibold whitespace-nowrap transition-colors ${
                    subTab === id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {history.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setHistory([]);
                  saveMotionHistory([]);
                }}
                className="min-h-[36px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-700 text-xs font-semibold text-slate-600 flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Xóa tất cả</span>
              </button>
            )}
          </div>

          {history.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-10 text-center">
              <History className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-bold text-slate-800">Chưa có trận đấu nào được lưu</p>
              <p className="text-xs text-slate-500 mt-1">
                Kết quả sẽ tự lưu khi hết trận hoặc khi bạn bấm nút Lưu trận trên bảng điểm.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {history.map((item) => (
                <article
                  key={item.id}
                  className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-col gap-2.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <div className="flex items-center gap-1.5 truncate font-mono tabular-nums">
                      <span>{formatHistoryDate(item.savedAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDurationClock(item.durationSec)}</span>
                      <span aria-hidden="true">·</span>
                      <span>Mốc {item.targetPoints}đ</span>
                    </div>
                    <button
                      type="button"
                      aria-label="Xóa lịch sử trận này"
                      onClick={() => {
                        setHistory((prev) => {
                          const next = prev.filter((r) => r.id !== item.id);
                          saveMotionHistory(next);
                          return next;
                        });
                      }}
                      className="p-1 text-slate-400 hover:text-rose-600 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {item.matchLabel && (
                    <p className="text-xs font-semibold text-[#0E7C5B]">
                      {item.matchLabel}
                      {item.syncedToTournament ? ' · Đã cập nhật bảng giải' : ''}
                    </p>
                  )}

                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                    <p
                      className={`text-sm truncate ${
                        item.winnerSide === 'left'
                          ? 'font-bold text-slate-950'
                          : 'font-medium text-slate-600'
                      }`}
                    >
                      {item.leftName}
                    </p>
                    <span className="font-mono text-lg font-black tabular-nums text-slate-900 px-2">
                      {item.leftScore} – {item.rightScore}
                    </span>
                    <p
                      className={`text-sm text-right truncate ${
                        item.winnerSide === 'right'
                          ? 'font-bold text-slate-950'
                          : 'font-medium text-slate-600'
                      }`}
                    >
                      {item.rightName}
                    </p>
                  </div>

                  <div className="text-xs text-slate-500 flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
                    <span>
                      Thắng:{' '}
                      <strong className="text-slate-800">{item.winnerName}</strong>
                    </span>
                    {item.sets && item.sets.length > 1 && (
                      <span className="font-mono tabular-nums">
                        {item.sets.map((s) => `${s.a}-${s.b}`).join(', ')}
                      </span>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
