import { useMemo, useState } from 'react';
import {
  Bell,
  BellRing,
  Check,
  Copy,
  Loader2,
  Megaphone,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AudioAnnouncementSettings,
  AudioVoiceName,
  Match,
  NotificationItem,
  TournamentState,
} from '../types';
import { CATEGORY_LABELS } from '../types';
import { compareMatchDateTime, formatDateShortVi } from '../lib/tournamentEngine';

interface NotificationsViewProps {
  state: TournamentState;
  isAdmin: boolean;
  audioSettings: AudioAnnouncementSettings;
  speakingId: string | null;
  loadingSpeechId: string | null;
  speakingTitle: string | null;
  onUpdateAudioSettings: (patch: Partial<AudioAnnouncementSettings>) => void;
  onTestSpeaker: () => void;
  onStopSpeaker: () => void;
  onSpeakNotification: (notif: NotificationItem) => void;
  onSpeakMatch: (match: Match) => void;
  onCallCourt: (match: Match) => Promise<void>;
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function NotificationsView({
  state,
  isAdmin,
  audioSettings,
  speakingId,
  loadingSpeechId,
  speakingTitle,
  onUpdateAudioSettings,
  onTestSpeaker,
  onStopSpeaker,
  onSpeakNotification,
  onSpeakMatch,
  onCallCourt,
}: NotificationsViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [callingId, setCallingId] = useState<string | null>(null);

  const courtQueue = useMemo(() => {
    const courts = Array.from({ length: state.courtsCount }, (_, i) => i + 1);
    return courts.map((courtNum) => {
      const onCourt = state.matches
        .filter((m) => m.court === courtNum)
        .sort((a, b) => {
          const dt = compareMatchDateTime(a, b);
          if (dt !== 0) return dt;
          return a.order - b.order;
        });
      const live = onCourt.find((m) => m.status === 'live') ?? null;
      const next = onCourt.find((m) => m.status === 'scheduled') ?? null;
      return { courtNum, live, next };
    });
  }, [state.matches, state.courtsCount]);

  async function copyMessage(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      // Clipboard fallback not needed in restricted contexts
    }
  }

  async function handleCall(match: Match) {
    setCallingId(match.id);
    try {
      await onCallCourt(match);
    } finally {
      setCallingId(null);
    }
  }

  const isBusySpeaking = Boolean(speakingId || loadingSpeechId);

  return (
    <div className="space-y-5">
      {/* Stadium PA Speaker Control Panel */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#0E7C5B]">
              Hệ thống loa sân đấu · Tự động đọc kết quả bốc thăm, tỉ số & gọi sân
            </p>
            <h2 className="text-lg md:text-xl font-bold text-slate-900 mt-0.5">
              Thông báo âm thanh & Gọi sân trực tiếp
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                onUpdateAudioSettings({ enabled: !audioSettings.enabled })
              }
              className={`min-h-[44px] px-4 py-2 rounded-xl border text-xs md:text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
                audioSettings.enabled
                  ? 'border-[#0E7C5B] bg-[#0E7C5B] text-white hover:bg-[#0B664A]'
                  : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
              }`}
            >
              {audioSettings.enabled ? (
                <Volume2 className="w-4 h-4" />
              ) : (
                <VolumeX className="w-4 h-4" />
              )}
              <span>
                {audioSettings.enabled ? 'Đang bật loa tự động' : 'Bật loa sân đấu'}
              </span>
            </button>

            <button
              type="button"
              onClick={isBusySpeaking ? onStopSpeaker : onTestSpeaker}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs md:text-sm font-semibold text-slate-700 flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              {isBusySpeaking ? (
                <>
                  <Square className="w-3.5 h-3.5 fill-current text-amber-700" />
                  <span>Dừng đọc</span>
                </>
              ) : (
                <>
                  <Megaphone className="w-4 h-4 text-[#0E7C5B]" />
                  <span>Thử loa</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Active speaking indicator */}
        {isBusySpeaking && speakingTitle && (
          <div className="bg-emerald-50 border border-emerald-200/80 rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-[#0E7C5B] font-semibold min-w-0">
              {loadingSpeechId ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <Volume2 className="w-4 h-4 shrink-0" />
              )}
              <span className="truncate">
                {loadingSpeechId ? 'Đang tạo giọng đọc: ' : 'Đang phát loa: '}
                {speakingTitle}
              </span>
            </div>
            <button
              type="button"
              onClick={onStopSpeaker}
              className="text-xs font-semibold text-slate-700 hover:text-slate-900 whitespace-nowrap shrink-0"
            >
              Tắt ngay
            </button>
          </div>
        )}

        {/* Voice & Category preferences */}
        <div className="pt-3 border-t border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-slate-600">Tự động đọc khi có:</span>
            {(
              [
                ['announceDraw', 'Kết quả bốc thăm'],
                ['announceResults', 'Kết quả trận đấu'],
                ['announceCourtCalls', 'Gọi sân kế tiếp'],
              ] as Array<[keyof Pick<AudioAnnouncementSettings, 'announceDraw' | 'announceResults' | 'announceCourtCalls'>, string]>
            ).map(([key, label]) => {
              const active = audioSettings[key];
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onUpdateAudioSettings({ [key]: !active })}
                  className={`min-h-[36px] px-3 rounded-xl border text-xs font-semibold transition-colors ${
                    active
                      ? 'border-[#0E7C5B] bg-emerald-50 text-[#0E7C5B]'
                      : 'border-slate-200 bg-white text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl shrink-0 self-start md:self-auto">
            {(
              [
                ['Kore', 'Giọng Nữ'],
                ['Fenrir', 'Giọng Nam'],
              ] as Array<[AudioVoiceName, string]>
            ).map(([voiceId, label]) => (
              <button
                key={voiceId}
                type="button"
                onClick={() => onUpdateAudioSettings({ voiceName: voiceId })}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  audioSettings.voiceName === voiceId
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Up Next per Court */}
      <section className="space-y-3">
        <h3 className="text-sm font-bold text-slate-900">
          Cặp đấu kế tiếp theo từng sân
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {courtQueue.map(({ courtNum, live, next }) => {
            const nextJobId = next ? `match_${next.id}` : null;
            const isSpeakingNext = nextJobId !== null && speakingId === nextJobId;
            const isLoadingNext = nextJobId !== null && loadingSpeechId === nextJobId;
            return (
              <div
                key={courtNum}
                className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="text-sm font-bold text-slate-900">Sân {courtNum}</span>
                    <span className="text-xs font-medium text-slate-500">
                      {live ? 'Đang thi đấu' : next ? 'Sẵn sàng gọi sân' : 'Trống lịch'}
                    </span>
                  </div>

                  {live && (
                    <div className="text-xs space-y-0.5">
                      <p className="text-[#0E7C5B] font-semibold">
                        Hiện tại · {CATEGORY_LABELS[live.category]} ({live.setsWonA}–{live.setsWonB})
                      </p>
                      <p className="text-slate-700 font-medium">
                        {live.pairAName} vs {live.pairBName}
                      </p>
                    </div>
                  )}

                  <div className="text-xs space-y-0.5">
                    <p className="text-amber-700 font-semibold">Cặp chuẩn bị tiếp theo</p>
                    {next ? (
                      <>
                        <p className="text-sm font-semibold text-slate-900">
                          {next.pairAName} vs {next.pairBName}
                        </p>
                        <p className="text-slate-500 font-mono tabular-nums">
                          {next.scheduledDate ? `${formatDateShortVi(next.scheduledDate)} · ` : ''}
                          {next.scheduledTime} · {CATEGORY_LABELS[next.category]} · {next.stageLabel}
                        </p>
                      </>
                    ) : (
                      <p className="text-slate-400">Không còn trận chờ trên sân này.</p>
                    )}
                  </div>
                </div>

                {next && (
                  <div className="pt-2 border-t border-slate-100 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onSpeakMatch(next)}
                      className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                        isSpeakingNext
                          ? 'border-[#0E7C5B] bg-emerald-50 text-[#0E7C5B]'
                          : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      {isLoadingNext ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0E7C5B]" />
                      ) : isSpeakingNext ? (
                        <Square className="w-3.5 h-3.5 fill-current" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5 text-[#0E7C5B]" />
                      )}
                      <span>{isSpeakingNext ? 'Dừng' : 'Đọc loa'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        copyMessage(
                          `next_${next.id}`,
                          `[Hội cầu lông Nguyễn Công Trứ · Sân ${courtNum} · ${next.scheduledDate ? `${formatDateShortVi(next.scheduledDate)} ` : ''}${next.scheduledTime}] Chuẩn bị thi đấu: ${next.pairAName} gặp ${next.pairBName} (${CATEGORY_LABELS[next.category]} - ${next.stageLabel}).`
                        )
                      }
                      aria-label="Chép Zalo"
                      className="min-w-[38px] min-h-[38px] px-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center justify-center gap-1"
                    >
                      {copiedId === `next_${next.id}` ? (
                        <Check className="w-3.5 h-3.5 text-[#0E7C5B]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>

                    {isAdmin && (
                      <button
                        type="button"
                        disabled={callingId === next.id}
                        onClick={() => handleCall(next)}
                        className="flex-1 min-h-[38px] px-3 rounded-xl bg-[#0E7C5B] hover:bg-[#0B664A] text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap"
                      >
                        <BellRing className="w-3.5 h-3.5" />
                        <span>Gọi sân</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Notification feed with 1-tap replay audio */}
      <section className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900">Lịch sử thông báo tự động</h3>
          <span className="text-xs text-slate-400">Nhấn biểu tượng loa để phát lại</span>
        </div>

        {state.notifications.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Chưa có thông báo nào. Thông báo sẽ tự động xuất hiện và phát loa khi bốc thăm, kết thúc trận hoặc gọi sân.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {state.notifications.map((n) => {
              const isCall = n.type === 'next_match' || n.type === 'court_call';
              const isSpeaking = speakingId === n.id;
              const isLoading = loadingSpeechId === n.id;
              return (
                <div
                  key={n.id}
                  className="p-4 md:px-5 flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                        isCall
                          ? 'bg-amber-50 text-amber-700'
                          : 'bg-emerald-50 text-[#0E7C5B]'
                      }`}
                    >
                      <Bell className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <span
                          className={
                            isCall
                              ? 'font-semibold text-amber-800'
                              : 'font-semibold text-slate-700'
                          }
                        >
                          {n.title}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {formatTime(n.createdAt)}
                        </span>
                      </div>
                      <p className="text-sm text-slate-800 mt-1 leading-relaxed">
                        {n.message}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onSpeakNotification(n)}
                      aria-label={isSpeaking ? 'Dừng phát loa' : 'Phát loa thông báo này'}
                      className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl transition-colors ${
                        isSpeaking
                          ? 'bg-emerald-50 text-[#0E7C5B]'
                          : 'text-slate-500 hover:text-[#0E7C5B] hover:bg-emerald-50/70'
                      }`}
                    >
                      {isLoading ? (
                        <Loader2 className="w-4 h-4 animate-spin text-[#0E7C5B]" />
                      ) : isSpeaking ? (
                        <Square className="w-3.5 h-3.5 fill-current" />
                      ) : (
                        <Volume2 className="w-4 h-4" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => copyMessage(n.id, `${n.title}: ${n.message}`)}
                      aria-label="Sao chép thông báo"
                      className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                    >
                      {copiedId === n.id ? (
                        <Check className="w-4 h-4 text-[#0E7C5B]" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
