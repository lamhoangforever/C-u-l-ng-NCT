import type {
  Match,
  NotificationItem,
  NotificationType,
  Pair,
  SetScore,
} from '../types.ts';
import { CATEGORY_LABELS } from '../types.ts';

export function formatPairForSpeech(pairName: string): string {
  return pairName
    .replace(/\s*\/\s*/g, ' và ')
    .replace(/\s*\+\s*/g, ' và ')
    .trim();
}

export function formatTimeForSpeech(hhmm?: string): string {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return '';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (m === 0) return `${h} giờ`;
  return `${h} giờ ${m} phút`;
}

export function formatDateForSpeech(yyyyMmDd?: string): string {
  if (!yyyyMmDd || !/^\d{4}-\d{2}-\d{2}$/.test(yyyyMmDd)) return '';
  const [, mStr, dStr] = yyyyMmDd.split('-');
  return `ngày ${Number(dStr)} tháng ${Number(mStr)}`;
}

export function formatSetsForSpeech(sets: SetScore[]): string {
  const valid = sets.filter((s) => s.a > 0 || s.b > 0);
  if (valid.length === 0) return '';
  const ordinals = ['ván một', 'ván hai', 'ván ba', 'ván bốn', 'ván năm'];
  return valid
    .map((s, idx) => `${ordinals[idx] ?? `ván ${idx + 1}`} ${s.a} ${s.b}`)
    .join(', ');
}

export function buildCourtCallSpeech(match: Match, afterCompleted?: Match): string {
  const cat = CATEGORY_LABELS[match.category];
  const pairA = formatPairForSpeech(match.pairAName);
  const pairB = formatPairForSpeech(match.pairBName);
  const dateText = formatDateForSpeech(match.scheduledDate);
  const timeText = formatTimeForSpeech(match.scheduledTime);
  const lead = afterCompleted
    ? `Trận đấu trước tại Sân ${match.court} vừa kết thúc. Xin mời cặp đấu tiếp theo vào Sân ${match.court}.`
    : `Thông báo gọi sân tại Sân ${match.court}.`;
  const whenClause =
    timeText && dateText
      ? ` Lịch thi đấu lúc ${timeText} ${dateText}.`
      : timeText
        ? ` Dự kiến lúc ${timeText}.`
        : '';
  return `${lead} Nội dung ${cat}, ${match.stageLabel}.${whenClause} Xin mời cặp ${pairA} gặp cặp ${pairB} khẩn trương vào Sân ${match.court} để chuẩn bị thi đấu.`;
}

export function buildMatchResultSpeech(match: Match): string {
  const cat = CATEGORY_LABELS[match.category];
  const isAWinner = match.winnerId === match.pairAId;
  const isBWinner = match.winnerId === match.pairBId;
  const pairA = formatPairForSpeech(match.pairAName);
  const pairB = formatPairForSpeech(match.pairBName);
  const setText = formatSetsForSpeech(match.sets);
  const setClause = setText ? ` Tỉ số các ván: ${setText}.` : '';

  if (isAWinner || isBWinner) {
    const winner = isAWinner ? pairA : pairB;
    const loser = isAWinner ? pairB : pairA;
    const winSets = isAWinner ? match.setsWonA : match.setsWonB;
    const loseSets = isAWinner ? match.setsWonB : match.setsWonA;
    return `Thông báo kết quả trận đấu, nội dung ${cat}, ${match.stageLabel}, Sân ${match.court}. Cặp ${winner} giành chiến thắng trước cặp ${loser} với tổng tỉ số ${winSets} ${loseSets}.${setClause}`;
  }

  return `Cập nhật tỉ số trận đấu tại Sân ${match.court}, nội dung ${cat}, ${match.stageLabel}. Cặp ${pairA} đang gặp cặp ${pairB}, tổng tỉ số ${match.setsWonA} ${match.setsWonB}.${setClause}`;
}

/**
 * Draw announcements ONLY announce the paired athlete names (no match date or time).
 */
export function buildPairDrawSpeech(pair: Pair): string {
  const cat = CATEGORY_LABELS[pair.category];
  return `Thông báo kết quả bốc thăm nội dung ${cat}. Vận động viên ${pair.playerNames[0]} ghép cặp cùng ${pair.playerNames[1]}, vào Bảng ${pair.groupId}.`;
}

/**
 * Bulk draw announcements ONLY announce the paired athlete names (no match date or time).
 */
export function buildBulkDrawSpeech(
  category: Pair['category'],
  pairs: Pair[]
): string {
  const cat = CATEGORY_LABELS[category];
  const pairList = pairs
    .map(
      (p, idx) =>
        `Cặp ${idx + 1}: ${p.playerNames[0]} và ${p.playerNames[1]}`
    )
    .join('. ');
  return `Thông báo kết quả bốc thăm nội dung ${cat}. ${pairList}.`;
}

export function sanitizeTextForSpeech(raw: string): string {
  return raw
    .replace(/\[Trình\s*([A-H])\]/gi, 'trình $1')
    .replace(/\[([A-H])\]/g, 'trình $1')
    .replace(/\b(\d{2}):(\d{2})\b/g, (_m, h, min) => formatTimeForSpeech(`${h}:${min}`))
    .replace(/\s*\/\s*/g, ' và ')
    .replace(/\s*·\s*/g, ', ')
    .replace(/\s+vs\.?\s+/gi, ' gặp ')
    .replace(/(\d+)\s*[–-]\s*(\d+)/g, '$1 $2')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function resolveNotificationSpeechText(notif: NotificationItem): string {
  if (notif.speechText && notif.speechText.trim().length > 0) {
    return notif.speechText.trim();
  }
  return sanitizeTextForSpeech(`${notif.title}. ${notif.message}`);
}

export function getAnnouncementStyle(type: NotificationType): string {
  switch (type) {
    case 'court_call':
    case 'next_match':
      return 'Clear, authoritative, friendly Vietnamese badminton stadium PA announcer calling players to court, crisp pronunciation, moderate-brisk pace';
    case 'draw_complete':
      return 'Upbeat, energetic, clear Vietnamese sports tournament emcee announcing random draw pairing results clearly';
    case 'match_finished':
    default:
      return 'Clear, warm, professional Vietnamese sports announcer reading final match score results distinctly';
  }
}
