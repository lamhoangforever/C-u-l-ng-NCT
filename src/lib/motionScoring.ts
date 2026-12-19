import type { SetScore } from '../types';

export type SensorAxis = 'x' | 'y' | 'z';
export type VoiceGender = 'female' | 'male';
export type VoiceRegion = 'north' | 'central' | 'south';
export type CourtSide = 'left' | 'right';
export type TeamId = 'A' | 'B';

export interface MotionSettings {
  axis: SensorAxis;
  threshold: number; // m/s^2, default 8
  invertLeftRight: boolean;
  gestureSwingEnabled: boolean;
  gestureUndoEnabled: boolean;
  gestureSwapEnabled: boolean;
  autoDarkMode: boolean; // default true (15s inactivity)
  speechEnabled: boolean;
  volume: number; // 0..1, default 1.0 (100%)
  rate: number; // 0.6..1.4, default 0.95
  voiceGender: VoiceGender;
  voiceRegion: VoiceRegion;
  selectedVoiceUri: string; // '' = auto
}

export const DEFAULT_MOTION_SETTINGS: MotionSettings = {
  axis: 'x',
  threshold: 8,
  invertLeftRight: false,
  gestureSwingEnabled: true,
  gestureUndoEnabled: true,
  gestureSwapEnabled: true,
  autoDarkMode: true,
  speechEnabled: true,
  volume: 1.0,
  rate: 0.95,
  voiceGender: 'female',
  voiceRegion: 'north',
  selectedVoiceUri: '',
};

export interface MotionHistoryRecord {
  id: string;
  savedAt: string;
  durationSec: number;
  targetPoints: number;
  deuce: boolean;
  leftName: string;
  rightName: string;
  leftScore: number;
  rightScore: number;
  winnerSide: 'left' | 'right' | 'draw';
  winnerName: string;
  matchId?: string;
  matchLabel?: string;
  sets?: SetScore[];
  syncedToTournament?: boolean;
}

const HISTORY_STORAGE_KEY = 'badminton_nct_motion_history_v1';
const SETTINGS_STORAGE_KEY = 'badminton_nct_motion_settings_v1';

export function loadMotionHistory(): MotionHistoryRecord[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MotionHistoryRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveMotionHistory(records: MotionHistoryRecord[]): void {
  try {
    window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(records.slice(0, 80)));
  } catch {
    // Ignore quota or privacy-mode storage errors
  }
}

export function loadMotionSettings(): MotionSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_MOTION_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<MotionSettings>;
    return {
      ...DEFAULT_MOTION_SETTINGS,
      ...parsed,
      threshold:
        typeof parsed.threshold === 'number' && Number.isFinite(parsed.threshold)
          ? Math.max(3, Math.min(20, parsed.threshold))
          : DEFAULT_MOTION_SETTINGS.threshold,
      volume:
        typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
          ? Math.max(0, Math.min(1, parsed.volume))
          : DEFAULT_MOTION_SETTINGS.volume,
      rate:
        typeof parsed.rate === 'number' && Number.isFinite(parsed.rate)
          ? Math.max(0.6, Math.min(1.4, parsed.rate))
          : DEFAULT_MOTION_SETTINGS.rate,
    };
  } catch {
    return { ...DEFAULT_MOTION_SETTINGS };
  }
}

export function saveMotionSettings(settings: MotionSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}

// --- Scoring Rule Helper (15 / 21 / 31 + Deuce toggle) ---

export function getMotionSetCap(targetPoints: number, deuce: boolean): number {
  if (!deuce) return targetPoints;
  if (targetPoints === 21) return 30;
  if (targetPoints === 15) return 21;
  if (targetPoints === 31) return 40;
  return targetPoints + 9;
}

export function checkMotionWinner(
  scoreA: number,
  scoreB: number,
  targetPoints: number,
  deuce: boolean
): TeamId | null {
  if (!deuce) {
    if (scoreA >= targetPoints && scoreA > scoreB) return 'A';
    if (scoreB >= targetPoints && scoreB > scoreA) return 'B';
    return null;
  }
  const cap = getMotionSetCap(targetPoints, true);
  if (scoreA >= cap && scoreA > scoreB) return 'A';
  if (scoreB >= cap && scoreB > scoreA) return 'B';
  if (scoreA >= targetPoints && scoreA - scoreB >= 2) return 'A';
  if (scoreB >= targetPoints && scoreB - scoreA >= 2) return 'B';
  return null;
}

// --- Web Audio Tones + Silent Keep-Alive ---

class MotionAudioEngine {
  private ctx: AudioContext | null = null;
  private keepAliveSource: AudioBufferSourceNode | null = null;
  private keepAliveGain: GainNode | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlock(): void {
    this.ensureContext();
  }

  startSilentKeepAlive(): void {
    const ctx = this.ensureContext();
    if (!ctx || this.keepAliveSource) return;
    try {
      // Loop a 1-second silent buffer at minimal gain so mobile browsers keep audio active
      const buffer = ctx.createBuffer(1, Math.max(8000, ctx.sampleRate), ctx.sampleRate);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0.00001;
      source.connect(gain);
      gain.connect(ctx.destination);
      source.start();
      this.keepAliveSource = source;
      this.keepAliveGain = gain;
    } catch {
      // Ignore Web Audio restriction errors
    }
  }

  stopSilentKeepAlive(): void {
    if (this.keepAliveSource) {
      try {
        this.keepAliveSource.stop();
        this.keepAliveSource.disconnect();
      } catch {
        // ignore
      }
      this.keepAliveSource = null;
    }
    if (this.keepAliveGain) {
      try {
        this.keepAliveGain.disconnect();
      } catch {
        // ignore
      }
      this.keepAliveGain = null;
    }
  }

  private playTone(
    freq: number,
    durationSec: number,
    delaySec = 0,
    type: OscillatorType = 'sine',
    volume = 0.22
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime + delaySec;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.001, volume), now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + durationSec + 0.02);
    } catch {
      // ignore audio failures
    }
  }

  playScoreTick(vol = 1): void {
    this.playTone(760, 0.08, 0, 'sine', 0.16 * vol);
  }

  playMinusTick(vol = 1): void {
    this.playTone(420, 0.07, 0, 'triangle', 0.14 * vol);
  }

  /** Single distinct beep for Undo (no "Hoàn tác" spoken) */
  playUndoBeep(vol = 1): void {
    this.playTone(540, 0.14, 0, 'triangle', 0.24 * vol);
  }

  /** Dedicated warm two-tone bell chime for Swap Sides (2s face-down) */
  playSwapBell(vol = 1): void {
    this.playTone(659.25, 0.22, 0, 'sine', 0.24 * vol);
    this.playTone(987.77, 0.34, 0.16, 'sine', 0.26 * vol);
  }

  /** Victory fanfare chord when match finishes */
  playVictoryFanfare(vol = 1): void {
    this.playTone(523.25, 0.18, 0, 'triangle', 0.22 * vol);
    this.playTone(659.25, 0.18, 0.12, 'triangle', 0.22 * vol);
    this.playTone(783.99, 0.2, 0.24, 'triangle', 0.24 * vol);
    this.playTone(1046.5, 0.48, 0.36, 'sine', 0.28 * vol);
  }
}

export const motionAudio = new MotionAudioEngine();

// --- Vietnamese Speech Synthesis Helper ---

export function listVietnameseVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const all = window.speechSynthesis.getVoices();
  return all.filter((v) => v.lang.toLowerCase().startsWith('vi'));
}

function selectBestVietnameseVoice(
  voices: SpeechSynthesisVoice[],
  settings: MotionSettings
): { voice: SpeechSynthesisVoice | null; singleVoiceFallback: boolean } {
  if (voices.length === 0) {
    return { voice: null, singleVoiceFallback: true };
  }
  if (settings.selectedVoiceUri) {
    const exact = voices.find((v) => v.voiceURI === settings.selectedVoiceUri);
    if (exact) {
      return { voice: exact, singleVoiceFallback: voices.length <= 1 };
    }
  }
  if (voices.length === 1) {
    return { voice: voices[0], singleVoiceFallback: true };
  }

  const femaleRe = /female|nữ|nu|linh|mai|my|lan|huong|hoai|anh|google tiếng việt/i;
  const maleRe = /male|nam|an|minh|tuan|hung|namminh/i;

  const preferred = voices.find((v) =>
    settings.voiceGender === 'male' ? maleRe.test(v.name) : femaleRe.test(v.name)
  );
  return {
    voice: preferred ?? voices[0],
    singleVoiceFallback: !preferred,
  };
}

export function cancelMotionSpeech(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore
  }
}

export function speakMotionText(text: string, settings: MotionSettings): void {
  if (!settings.speechEnabled) return;
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  const clean = text.trim();
  if (!clean) return;

  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(clean);
    utter.lang = 'vi-VN';
    utter.volume = Math.max(0, Math.min(1, settings.volume));

    const viVoices = listVietnameseVoices();
    const { voice, singleVoiceFallback } = selectBestVietnameseVoice(viVoices, settings);
    if (voice) {
      utter.voice = voice;
      utter.lang = voice.lang || 'vi-VN';
    }

    // Apply gender & region pitch/rate offsets (especially helpful when only 1 Vietnamese voice exists)
    let pitch = 1.0;
    let rateMult = 1.0;

    if (singleVoiceFallback || !settings.selectedVoiceUri) {
      pitch = settings.voiceGender === 'male' ? 0.82 : 1.1;
    }

    if (settings.voiceRegion === 'central') {
      pitch -= 0.05;
      rateMult *= 0.96;
    } else if (settings.voiceRegion === 'south') {
      pitch += 0.06;
      rateMult *= 1.03;
    }

    utter.pitch = Math.max(0.55, Math.min(1.55, pitch));
    utter.rate = Math.max(0.55, Math.min(1.65, settings.rate * rateMult));

    window.speechSynthesis.speak(utter);
  } catch {
    // ignore browser speech errors
  }
}

/**
 * Concise score phrasing: scoring side first, other side second.
 * Tied score -> "{n} đều".
 */
export function formatConciseScoreSpeech(scorerScore: number, otherScore: number): string {
  if (scorerScore === otherScore) {
    return `${scorerScore} đều`;
  }
  return `${scorerScore}, ${otherScore}`;
}

// --- Screen Wake Lock Helper ---

interface WakeLockSentinelLike {
  released: boolean;
  release(): Promise<void>;
  addEventListener?: (type: string, listener: () => void) => void;
}

export class ScreenWakeLockController {
  private sentinel: WakeLockSentinelLike | null = null;

  isSupported(): boolean {
    return (
      typeof navigator !== 'undefined' &&
      'wakeLock' in navigator &&
      typeof (navigator as unknown as { wakeLock?: { request?: unknown } }).wakeLock?.request ===
        'function'
    );
  }

  async request(): Promise<boolean> {
    if (!this.isSupported()) return false;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      return false;
    }
    if (this.sentinel && !this.sentinel.released) {
      return true;
    }
    try {
      const nav = navigator as unknown as {
        wakeLock: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
      };
      const next = await nav.wakeLock.request('screen');
      this.sentinel = next;
      next.addEventListener?.('release', () => {
        if (this.sentinel === next) {
          this.sentinel = null;
        }
      });
      return true;
    } catch {
      return false;
    }
  }

  async release(): Promise<void> {
    const current = this.sentinel;
    this.sentinel = null;
    if (current && !current.released) {
      try {
        await current.release();
      } catch {
        // ignore
      }
    }
  }
}

// --- Motion Sensor Permission & Physics ---

export function isValidAxisNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export async function requestDeviceMotionPermission(): Promise<{
  ok: boolean;
  error?: string;
}> {
  if (typeof window === 'undefined' || typeof DeviceMotionEvent === 'undefined') {
    return {
      ok: false,
      error: 'Trình duyệt này không hỗ trợ cảm biến chuyển động (DeviceMotionEvent).',
    };
  }
  const dme = DeviceMotionEvent as unknown as {
    requestPermission?: () => Promise<'granted' | 'denied'>;
  };
  if (typeof dme.requestPermission === 'function') {
    try {
      const result = await dme.requestPermission();
      if (result !== 'granted') {
        return {
          ok: false,
          error:
            'Quyền truy cập cảm biến bị từ chối. Vào Cài đặt Safari / quyền trang web để cho phép Chuyển động & Hướng.',
        };
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? `Không thể xin quyền cảm biến: ${err.message}`
            : 'Không thể xin quyền cảm biến trên thiết bị này.',
      };
    }
  }
  return { ok: true };
}

export interface MotionDiagnosticsSnapshot {
  signalCount: number;
  x: number;
  y: number;
  z: number;
  gz: number;
  axisValue: number;
  lastPeak: number;
  usingFallbackGravityFilter: boolean;
  faceDownState: 'up' | 'down_hold' | 'swapped_hold';
  faceDownElapsedMs: number;
}

export interface GestureDetectorCallbacks {
  onSwingScore: (side: CourtSide, peak: number) => void;
  onFlipUndo: () => void;
  onHoldSwap: () => void;
}

/**
 * Robust gesture recognizer separating:
 * - Swing Left/Right (+1) with 180ms flip-guard confirmation & 1.2s cooldown
 * - Quick Flip Face-Down (gz < -7.5 for >=120ms) -> Face-Up (gz > 6.8) within 0.22–1.2s -> Undo
 * - Face-Down Hold (>=2.0s) -> Swap Sides (immediate bell + speech while held)
 * - Full swing lock while face-down + 0.85s after returning face-up
 */
export class BadmintonMotionDetector {
  private gravity = { x: 0, y: 0, z: 9.8, initialized: false };
  private signalCount = 0;
  private lastPeak = 0;
  private lastSwingScoredAt = -10000;
  private swingLockedUntil = 0;
  private faceDownCandidateSince: number | null = null;
  private faceDownConfirmedAt: number | null = null;
  private swapTriggeredForFlip = false;
  private pendingSwing: {
    side: CourtSide;
    peak: number;
    timerId: number;
  } | null = null;

  private lastDiag: MotionDiagnosticsSnapshot = {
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
  };

  reset(): void {
    this.clearPendingSwing();
    this.gravity = { x: 0, y: 0, z: 9.8, initialized: false };
    this.signalCount = 0;
    this.lastPeak = 0;
    this.lastSwingScoredAt = -10000;
    this.swingLockedUntil = 0;
    this.faceDownCandidateSince = null;
    this.faceDownConfirmedAt = null;
    this.swapTriggeredForFlip = false;
    this.lastDiag = {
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
    };
  }

  getDiagnostics(): MotionDiagnosticsSnapshot {
    return this.lastDiag;
  }

  private clearPendingSwing(): void {
    if (this.pendingSwing !== null) {
      window.clearTimeout(this.pendingSwing.timerId);
      this.pendingSwing = null;
    }
  }

  processEvent(
    event: DeviceMotionEvent,
    settings: MotionSettings,
    matchFinished: boolean,
    callbacks: GestureDetectorCallbacks
  ): MotionDiagnosticsSnapshot {
    const now = performance.now();
    const acc = event.acceleration;
    const accG = event.accelerationIncludingGravity;

    const hasValidAcc =
      acc !== null &&
      isValidAxisNumber(acc.x) &&
      isValidAxisNumber(acc.y) &&
      isValidAxisNumber(acc.z);

    const hasValidAccG =
      accG !== null &&
      isValidAxisNumber(accG.x) &&
      isValidAxisNumber(accG.y) &&
      isValidAxisNumber(accG.z);

    if (!hasValidAcc && !hasValidAccG) {
      return this.lastDiag;
    }

    this.signalCount += 1;

    // Update gravity low-pass filter whenever accelerationIncludingGravity is available
    let gz = this.gravity.z;
    if (hasValidAccG) {
      const gxRaw = accG.x;
      const gyRaw = accG.y;
      const gzRaw = accG.z;
      if (!this.gravity.initialized) {
        this.gravity = { x: gxRaw, y: gyRaw, z: gzRaw, initialized: true };
      } else {
        const alpha = 0.8;
        this.gravity.x = alpha * this.gravity.x + (1 - alpha) * gxRaw;
        this.gravity.y = alpha * this.gravity.y + (1 - alpha) * gyRaw;
        this.gravity.z = alpha * this.gravity.z + (1 - alpha) * gzRaw;
      }
      gz = gzRaw;
    }

    let lx = 0;
    let ly = 0;
    let lz = 0;
    let usingFallbackGravityFilter = false;

    if (hasValidAcc) {
      lx = acc.x;
      ly = acc.y;
      lz = acc.z;
    } else if (hasValidAccG) {
      usingFallbackGravityFilter = true;
      lx = accG.x - this.gravity.x;
      ly = accG.y - this.gravity.y;
      lz = accG.z - this.gravity.z;
    }

    // --- 1. Flip / Face-down State Machine ---
    if (hasValidAccG) {
      if (gz < -7.5) {
        // Phone is face-down: lock swing scoring & cancel pending swing immediately
        this.clearPendingSwing();
        this.swingLockedUntil = Math.max(this.swingLockedUntil, now + 850);

        if (this.faceDownCandidateSince === null) {
          this.faceDownCandidateSince = now;
        }
        if (this.faceDownConfirmedAt === null && now - this.faceDownCandidateSince >= 120) {
          this.faceDownConfirmedAt = now;
        }
        if (
          this.faceDownConfirmedAt !== null &&
          !this.swapTriggeredForFlip &&
          settings.gestureSwapEnabled &&
          now - this.faceDownConfirmedAt >= 2000
        ) {
          this.swapTriggeredForFlip = true;
          callbacks.onHoldSwap();
        }
      } else if (gz > 6.8) {
        // Phone returned face-up
        if (this.faceDownConfirmedAt !== null) {
          const heldMs = now - this.faceDownConfirmedAt;
          this.clearPendingSwing();
          // Lock swing scoring for 850ms after returning face-up
          this.swingLockedUntil = Math.max(this.swingLockedUntil, now + 850);

          if (
            !this.swapTriggeredForFlip &&
            settings.gestureUndoEnabled &&
            heldMs >= 220 &&
            heldMs <= 1200
          ) {
            callbacks.onFlipUndo();
          }
        }
        this.faceDownCandidateSince = null;
        this.faceDownConfirmedAt = null;
        this.swapTriggeredForFlip = false;
      } else {
        // Mid-flip transition zone
        if (gz < -2.5) {
          this.clearPendingSwing();
        }
        if (this.faceDownConfirmedAt !== null) {
          this.swingLockedUntil = Math.max(this.swingLockedUntil, now + 850);
        } else if (gz > -5.5) {
          this.faceDownCandidateSince = null;
        }
      }
    }

    // --- 2. Swing Detection (+1) ---
    const axisValue = settings.axis === 'x' ? lx : settings.axis === 'y' ? ly : lz;
    const absAxis = Math.abs(axisValue);

    const canScoreSwing =
      settings.gestureSwingEnabled &&
      !matchFinished &&
      this.faceDownCandidateSince === null &&
      this.faceDownConfirmedAt === null &&
      now >= this.swingLockedUntil &&
      now - this.lastSwingScoredAt >= 1200;

    if (canScoreSwing && absAxis >= settings.threshold) {
      if (this.pendingSwing === null) {
        const rawSide: CourtSide = axisValue < 0 ? 'left' : 'right';
        const side: CourtSide = settings.invertLeftRight
          ? rawSide === 'left'
            ? 'right'
            : 'left'
          : rawSide;
        const peak = absAxis;
        this.lastPeak = peak;

        // 180ms confirmation window to prevent false +1 when starting a phone flip
        const timerId = window.setTimeout(() => {
          const pending = this.pendingSwing;
          if (!pending) return;
          this.pendingSwing = null;
          const confirmNow = performance.now();
          if (
            this.faceDownCandidateSince !== null ||
            this.faceDownConfirmedAt !== null ||
            confirmNow < this.swingLockedUntil
          ) {
            return;
          }
          this.lastSwingScoredAt = confirmNow;
          callbacks.onSwingScore(pending.side, pending.peak);
        }, 180);

        this.pendingSwing = { side, peak, timerId };
      } else if (absAxis > this.pendingSwing.peak) {
        this.pendingSwing.peak = absAxis;
        this.lastPeak = absAxis;
      }
    }

    const faceDownElapsedMs =
      this.faceDownConfirmedAt !== null ? Math.max(0, Math.round(now - this.faceDownConfirmedAt)) : 0;
    const faceDownState: MotionDiagnosticsSnapshot['faceDownState'] =
      this.faceDownConfirmedAt === null
        ? 'up'
        : this.swapTriggeredForFlip
          ? 'swapped_hold'
          : 'down_hold';

    this.lastDiag = {
      signalCount: this.signalCount,
      x: lx,
      y: ly,
      z: lz,
      gz,
      axisValue,
      lastPeak: this.lastPeak,
      usingFallbackGravityFilter,
      faceDownState,
      faceDownElapsedMs,
    };

    return this.lastDiag;
  }
}

export function formatDurationClock(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
