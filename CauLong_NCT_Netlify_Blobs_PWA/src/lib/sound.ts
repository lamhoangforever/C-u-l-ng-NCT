import type { AudioVoiceName, NotificationType } from '../types';
import { api } from './api';

export interface AnnouncementJob {
  id: string;
  title: string;
  text: string;
  type: NotificationType;
  voiceName: AudioVoiceName;
  notificationId?: string;
}

export interface AnnouncerSnapshot {
  speakingId: string | null;
  loadingId: string | null;
  speakingTitle: string | null;
  queueLength: number;
  lastError: string | null;
}

type AnnouncerListener = (snap: AnnouncerSnapshot) => void;

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function unlockCourtAudio(): void {
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
}

export function playCourtChime(type: NotificationType = 'court_call'): Promise<void> {
  return new Promise((resolve) => {
    try {
      const ctx = getAudioContext();
      if (!ctx) {
        resolve();
        return;
      }
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      const now = ctx.currentTime;
      const notes =
        type === 'draw_complete'
          ? [587.33, 739.99, 880] // D5 -> F#5 -> A5 bright fanfare
          : type === 'match_finished'
            ? [523.25, 783.99] // C5 -> G5 warm resolution
            : [659.25, 830.61, 987.77]; // E5 -> G#5 -> B5 stadium PA chime

      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        const startAt = now + idx * 0.13;
        osc.frequency.setValueAtTime(freq, startAt);
        gain.gain.setValueAtTime(0.001, startAt);
        gain.gain.exponentialRampToValueAtTime(0.16, startAt + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.001, startAt + 0.34);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(startAt);
        osc.stop(startAt + 0.36);
      });

      const waitMs = notes.length * 130 + 180;
      window.setTimeout(resolve, waitMs);
    } catch {
      resolve();
    }
  });
}

export function sendBrowserNotification(title: string, body: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission === 'granted') {
    try {
      new Notification(title, { body });
    } catch {
      // Ignore environments where Notification constructor is restricted
    }
  }
}

function base64ToBlobUrl(base64: string, mimeType: string): string {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  return URL.createObjectURL(blob);
}

function speakWithBrowserFallback(text: string): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve();
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'vi-VN';
      utter.rate = 1.02;
      utter.pitch = 1;
      const voices = window.speechSynthesis.getVoices();
      const viVoice = voices.find((v) => v.lang.toLowerCase().startsWith('vi'));
      if (viVoice) {
        utter.voice = viVoice;
      }
      utter.onend = () => resolve();
      utter.onerror = () => resolve();
      window.speechSynthesis.speak(utter);
    } catch {
      resolve();
    }
  });
}

class CourtAudioAnnouncer {
  private queue: AnnouncementJob[] = [];
  private listeners = new Set<AnnouncerListener>();
  private currentAudio: HTMLAudioElement | null = null;
  private running = false;
  private generation = 0;
  private audioUrlCache = new Map<string, string>();
  private snapshot: AnnouncerSnapshot = {
    speakingId: null,
    loadingId: null,
    speakingTitle: null,
    queueLength: 0,
    lastError: null,
  };

  subscribe(listener: AnnouncerListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): AnnouncerSnapshot {
    return this.snapshot;
  }

  private emit(patch: Partial<AnnouncerSnapshot>): void {
    this.snapshot = {
      ...this.snapshot,
      ...patch,
      queueLength: this.queue.length,
    };
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }

  enqueue(job: AnnouncementJob): void {
    unlockCourtAudio();
    this.queue.push(job);
    this.emit({ lastError: null });
    if (!this.running) {
      void this.processQueue();
    }
  }

  speakNow(job: AnnouncementJob): void {
    unlockCourtAudio();
    this.stop();
    this.queue.push(job);
    this.emit({ lastError: null });
    void this.processQueue();
  }

  stop(): void {
    this.generation += 1;
    this.queue = [];
    if (this.currentAudio) {
      try {
        this.currentAudio.pause();
        this.currentAudio.currentTime = 0;
      } catch {
        // Ignore
      }
      this.currentAudio = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
    this.running = false;
    this.emit({
      speakingId: null,
      loadingId: null,
      speakingTitle: null,
      queueLength: 0,
    });
  }

  private getCachedUrl(key: string): string | null {
    return this.audioUrlCache.get(key) ?? null;
  }

  private setCachedUrl(key: string, url: string): void {
    if (this.audioUrlCache.size >= 30) {
      const oldestKey = this.audioUrlCache.keys().next().value;
      if (oldestKey) {
        const oldUrl = this.audioUrlCache.get(oldestKey);
        if (oldUrl) URL.revokeObjectURL(oldUrl);
        this.audioUrlCache.delete(oldestKey);
      }
    }
    this.audioUrlCache.set(key, url);
  }

  private async processQueue(): Promise<void> {
    if (this.running) return;
    this.running = true;
    const myGen = this.generation;

    while (this.queue.length > 0 && myGen === this.generation) {
      const job = this.queue.shift()!;
      this.emit({
        loadingId: job.id,
        speakingId: null,
        speakingTitle: job.title,
        lastError: null,
      });

      const cacheKey = `${job.voiceName}:${job.type}:${job.text}`;
      let wavUrl = this.getCachedUrl(cacheKey);

      // Start chime in parallel with fetching TTS audio for snappy perceived latency
      const chimePromise = playCourtChime(job.type);

      if (!wavUrl) {
        try {
          const res = await api.synthesizeSpeech({
            notificationId: job.notificationId,
            text: job.text,
            voiceName: job.voiceName,
            type: job.type,
          });
          if (myGen !== this.generation) break;
          wavUrl = base64ToBlobUrl(res.audioBase64, res.mimeType || 'audio/wav');
          this.setCachedUrl(cacheKey, wavUrl);
        } catch {
          wavUrl = null;
        }
      }

      await chimePromise;
      if (myGen !== this.generation) break;

      this.emit({
        loadingId: null,
        speakingId: job.id,
        speakingTitle: job.title,
      });

      if (wavUrl) {
        const played = await this.playAudioUrl(wavUrl, myGen);
        if (!played && myGen === this.generation) {
          await speakWithBrowserFallback(job.text);
        }
      } else if (myGen === this.generation) {
        await speakWithBrowserFallback(job.text);
      }

      if (myGen !== this.generation) break;

      if (this.queue.length > 0) {
        await new Promise((resolve) => window.setTimeout(resolve, 350));
      }
    }

    if (myGen === this.generation) {
      this.running = false;
      this.emit({
        speakingId: null,
        loadingId: null,
        speakingTitle: null,
      });
    }
  }

  private playAudioUrl(url: string, gen: number): Promise<boolean> {
    return new Promise((resolve) => {
      try {
        const audio = new Audio(url);
        this.currentAudio = audio;
        const finish = (ok: boolean) => {
          if (this.currentAudio === audio) {
            this.currentAudio = null;
          }
          resolve(ok);
        };
        audio.onended = () => finish(true);
        audio.onerror = () => finish(false);
        audio
          .play()
          .then(() => {
            if (gen !== this.generation) {
              audio.pause();
              finish(false);
            }
          })
          .catch(() => finish(false));
      } catch {
        resolve(false);
      }
    });
  }
}

export const courtAnnouncer = new CourtAudioAnnouncer();
