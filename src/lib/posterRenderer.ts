import type { Category, Match, StandingRow, TournamentState } from '../types';
import { CATEGORY_LABELS } from '../types';
import {
  compareMatchDateTime,
  computeFinalRoundRobinStandings,
  computeGroupStandings,
  DEFAULT_FINAL_FORMAT,
  DEFAULT_QUALIFYING_FORMAT,
  formatDateFullVi,
  formatDateShortVi,
} from './tournamentEngine';

export type PosterScope = Category | 'ALL';
export type PosterOrientation = 'portrait' | 'landscape';

export interface PosterOptions {
  scope: PosterScope;
  orientation: PosterOrientation;
  showGroups: boolean;
  showBracket: boolean;
  showSchedule: boolean;
  blankScoresForWall: boolean;
}

const COLORS = {
  bg: '#FAFBF9',
  cardBg: '#FFFFFF',
  headerBg: '#0B5D44',
  headerDark: '#074230',
  emerald: '#0E7C5B',
  emeraldSoft: '#ECFDF5',
  gold: '#D97706',
  goldSoft: '#FEF3C7',
  ink: '#0F172A',
  muted: '#475569',
  subtle: '#94A3B8',
  border: '#CBD5E1',
  lineSoft: '#E2E8F0',
};

const FONT_SANS = '"Be Vietnam Pro", "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
const FONT_DISPLAY = '"Plus Jakarta Sans", "Be Vietnam Pro", system-ui, sans-serif';
const FONT_MONO = '"JetBrains Mono", ui-monospace, monospace';

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

function formatMatchScoreForPoster(match: Match, blankForWall: boolean): string {
  if (blankForWall || match.status === 'scheduled') {
    return '____ – ____';
  }
  const playedSets = match.sets.filter((s) => s.a > 0 || s.b > 0);
  if (playedSets.length === 0) return '____ – ____';
  if (playedSets.length === 1) {
    return `${playedSets[0].a}–${playedSets[0].b}`;
  }
  return `${match.setsWonA}–${match.setsWonB} (${playedSets.map((s) => `${s.a}-${s.b}`).join(', ')})`;
}

interface BracketSlot {
  label: string;
  teamA: string;
  teamB: string;
  scoreA: string;
  scoreB: string;
  meta: string;
  winnerSide?: 'A' | 'B' | null;
}

function resolveCategoryBracket(
  state: TournamentState,
  category: Category,
  standings: Record<string, StandingRow[]>,
  blankForWall: boolean
): {
  semis: BracketSlot[];
  final: BracketSlot;
  champion: string;
} {
  const catMatches = state.matches.filter((m) => m.category === category);
  const semiMatches = catMatches
    .filter((m) => m.stage === 'semi')
    .sort((a, b) => a.order - b.order);
  const finalMatch = catMatches.find((m) => m.stage === 'final') ?? null;

  const groupKeys = Object.keys(standings).sort();
  const formatSlotScore = (m: Match, side: 'A' | 'B'): string => {
    if (blankForWall || m.status === 'scheduled') return '';
    if (m.sets.length === 1) {
      return String(side === 'A' ? m.sets[0].a : m.sets[0].b);
    }
    return String(side === 'A' ? m.setsWonA : m.setsWonB);
  };

  const makeMeta = (m: Match): string => {
    const dt = m.scheduledDate ? `${formatDateShortVi(m.scheduledDate)} · ` : '';
    return `${dt}${m.scheduledTime} · Sân ${m.court}`;
  };

  const semis: BracketSlot[] = [];

  if (semiMatches.length >= 2) {
    for (let i = 0; i < 2; i++) {
      const m = semiMatches[i];
      semis.push({
        label: `BÁN KẾT ${i + 1}`,
        teamA: m.pairAName,
        teamB: m.pairBName,
        scoreA: formatSlotScore(m, 'A'),
        scoreB: formatSlotScore(m, 'B'),
        meta: makeMeta(m),
        winnerSide:
          !blankForWall && m.status === 'completed'
            ? m.winnerId === m.pairAId
              ? 'A'
              : m.winnerId === m.pairBId
                ? 'B'
                : null
            : null,
      });
    }
  } else if (groupKeys.length === 3) {
    const qualFmt = state.qualifyingFormat ?? DEFAULT_QUALIFYING_FORMAT;
    semis.push({
      label: 'BÁN KẾT 1',
      teamA: `Nhất Bảng ${groupKeys[0]}`,
      teamB: 'Nhì xuất sắc nhất',
      scoreA: '',
      scoreB: '',
      meta: `${qualFmt.bestOf} ván · ${qualFmt.pointsPerSet}đ`,
    });
    semis.push({
      label: 'BÁN KẾT 2',
      teamA: `Nhất Bảng ${groupKeys[1]}`,
      teamB: `Nhất Bảng ${groupKeys[2]}`,
      scoreA: '',
      scoreB: '',
      meta: `${qualFmt.bestOf} ván · ${qualFmt.pointsPerSet}đ`,
    });
  } else if (groupKeys.length >= 4) {
    const qualFmt = state.qualifyingFormat ?? DEFAULT_QUALIFYING_FORMAT;
    semis.push({
      label: 'BÁN KẾT 1',
      teamA: `Nhất Bảng ${groupKeys[0]}`,
      teamB: `Nhất Bảng ${groupKeys[3]}`,
      scoreA: '',
      scoreB: '',
      meta: `${qualFmt.bestOf} ván · ${qualFmt.pointsPerSet}đ`,
    });
    semis.push({
      label: 'BÁN KẾT 2',
      teamA: `Nhất Bảng ${groupKeys[1]}`,
      teamB: `Nhất Bảng ${groupKeys[2]}`,
      scoreA: '',
      scoreB: '',
      meta: `${qualFmt.bestOf} ván · ${qualFmt.pointsPerSet}đ`,
    });
  } else if (groupKeys.length === 2) {
    const qualFmt = state.qualifyingFormat ?? DEFAULT_QUALIFYING_FORMAT;
    semis.push({
      label: 'BÁN KẾT 1',
      teamA: `Nhất Bảng ${groupKeys[0]}`,
      teamB: `Nhì Bảng ${groupKeys[1]}`,
      scoreA: '',
      scoreB: '',
      meta: `${qualFmt.bestOf} ván · ${qualFmt.pointsPerSet}đ`,
    });
    semis.push({
      label: 'BÁN KẾT 2',
      teamA: `Nhất Bảng ${groupKeys[1]}`,
      teamB: `Nhì Bảng ${groupKeys[0]}`,
      scoreA: '',
      scoreB: '',
      meta: `${qualFmt.bestOf} ván · ${qualFmt.pointsPerSet}đ`,
    });
  } else if (groupKeys.length === 1 && (standings[groupKeys[0]]?.length ?? 0) >= 4) {
    const qualFmt = state.qualifyingFormat ?? DEFAULT_QUALIFYING_FORMAT;
    semis.push({
      label: 'BÁN KẾT 1',
      teamA: `Hạng 1 Bảng ${groupKeys[0]}`,
      teamB: `Hạng 4 Bảng ${groupKeys[0]}`,
      scoreA: '',
      scoreB: '',
      meta: `${qualFmt.bestOf} ván · ${qualFmt.pointsPerSet}đ`,
    });
    semis.push({
      label: 'BÁN KẾT 2',
      teamA: `Hạng 2 Bảng ${groupKeys[0]}`,
      teamB: `Hạng 3 Bảng ${groupKeys[0]}`,
      scoreA: '',
      scoreB: '',
      meta: `${qualFmt.bestOf} ván · ${qualFmt.pointsPerSet}đ`,
    });
  }

  const finalFmt = state.finalFormat ?? DEFAULT_FINAL_FORMAT;
  const finalSlot: BracketSlot = finalMatch
    ? {
        label: 'CHUNG KẾT',
        teamA: finalMatch.pairAName,
        teamB: finalMatch.pairBName,
        scoreA: formatSlotScore(finalMatch, 'A'),
        scoreB: formatSlotScore(finalMatch, 'B'),
        meta: `${makeMeta(finalMatch)} · ${finalFmt.bestOf} ván ${finalFmt.pointsPerSet}đ`,
        winnerSide:
          !blankForWall && finalMatch.status === 'completed'
            ? finalMatch.winnerId === finalMatch.pairAId
              ? 'A'
              : finalMatch.winnerId === finalMatch.pairBId
                ? 'B'
                : null
            : null,
      }
    : {
        label: 'CHUNG KẾT',
        teamA: semis.length === 2 ? 'Thắng Bán kết 1' : 'Hạng 1 Vòng bảng',
        teamB: semis.length === 2 ? 'Thắng Bán kết 2' : 'Hạng 2 Vòng bảng',
        scoreA: '',
        scoreB: '',
        meta: `${finalFmt.bestOf} ván · ${finalFmt.pointsPerSet} điểm`,
      };

  let champion = '';
  if (!blankForWall && finalMatch && finalMatch.status === 'completed' && finalMatch.winnerId) {
    champion =
      finalMatch.winnerId === finalMatch.pairAId
        ? finalMatch.pairAName
        : finalMatch.pairBName;
  }

  return { semis, final: finalSlot, champion };
}

function measureCategoryBlockHeight(
  state: TournamentState,
  category: Category,
  options: PosterOptions,
  contentWidth: number
): number {
  let h = 68; // Category section heading bar

  const standings = computeGroupStandings(state.pairs, state.matches, category);
  const groupKeys = Object.keys(standings).sort();
  const catMatches = state.matches.filter((m) => m.category === category);

  if (options.showGroups) {
    h += 44; // Subsection title
    if (groupKeys.length === 0) {
      h += 76;
    } else {
      const cols = options.orientation === 'landscape' && groupKeys.length >= 3 ? 3 : Math.min(2, groupKeys.length);
      const rows = Math.ceil(groupKeys.length / cols);
      for (let r = 0; r < rows; r++) {
        let maxPairCount = 0;
        for (let c = 0; c < cols; c++) {
          const gKey = groupKeys[r * cols + c];
          if (!gKey) continue;
          maxPairCount = Math.max(maxPairCount, standings[gKey].length);
        }
        const cardH = 56 + 38 + Math.max(1, maxPairCount) * 52 + 16;
        h += cardH + 24;
      }
    }
  }

  if (options.showBracket) {
    h += 44; // Subsection title
    const hasThreeGroupFlow =
      groupKeys.length === 3 ||
      catMatches.some((m) => m.stage === 'playoff' || m.stage === 'final_round_robin');
    if (hasThreeGroupFlow) {
      const playoffRowH = 132;
      const rrRows = computeFinalRoundRobinStandings(state.pairs, state.matches, category);
      const rowCount = Math.max(3, rrRows.length);
      const tableH = 54 + 36 + rowCount * 52 + 12;
      const podiumH = 128;
      h += playoffRowH + 34 + tableH + 22 + podiumH + 28;
    } else {
      const bracket = resolveCategoryBracket(state, category, standings, options.blankScoresForWall);
      h += bracket.semis.length === 2 ? 320 : 185;
      h += 28;
    }
  }

  if (options.showSchedule) {
    h += 44; // Subsection title
    if (catMatches.length === 0) {
      h += 70;
    } else {
      const twoCols = contentWidth >= 1900 && catMatches.length > 8;
      const rowsNeeded = twoCols ? Math.ceil(catMatches.length / 2) : catMatches.length;
      h += 44 + rowsNeeded * 46 + 24;
    }
  }

  return h + 26;
}

export function renderTournamentPosterCanvas(
  state: TournamentState,
  options: PosterOptions
): HTMLCanvasElement {
  const width = options.orientation === 'landscape' ? 2480 : 1754;
  const padX = 88;
  const contentWidth = width - padX * 2;

  const categories: Category[] =
    options.scope === 'ALL' ? ['MD', 'WD', 'XD'] : [options.scope];

  const headerH = 290;
  const footerH = 86;
  let totalHeight = headerH + 54;
  for (const cat of categories) {
    totalHeight += measureCategoryBlockHeight(state, cat, options, contentWidth);
  }
  totalHeight += footerH + 36;

  // Keep pleasing minimum A-series poster proportions
  const minHeight = options.orientation === 'landscape' ? 1680 : 2400;
  const height = Math.max(minHeight, totalHeight);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // 1. Base paper background
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle decorative outer frame
  ctx.strokeStyle = COLORS.emerald;
  ctx.lineWidth = 6;
  ctx.strokeRect(24, 24, width - 48, height - 48);
  ctx.strokeStyle = '#D1FAE5';
  ctx.lineWidth = 2;
  ctx.strokeRect(34, 34, width - 68, height - 68);

  // 2. Hero Header Banner
  const hdrX = 48;
  const hdrY = 48;
  const hdrW = width - 96;
  const hdrH = headerH - 48;
  drawRoundRect(ctx, hdrX, hdrY, hdrW, hdrH, 24);
  ctx.fillStyle = COLORS.headerBg;
  ctx.fill();

  // Subtle badminton court line motif inside header
  ctx.save();
  drawRoundRect(ctx, hdrX, hdrY, hdrW, hdrH, 24);
  ctx.clip();
  ctx.strokeStyle = 'rgba(255,255,255,0.10)';
  ctx.lineWidth = 3;
  // Left court lines
  ctx.strokeRect(hdrX + 28, hdrY + 24, 220, hdrH - 48);
  ctx.beginPath();
  ctx.moveTo(hdrX + 138, hdrY + 24);
  ctx.lineTo(hdrX + 138, hdrY + hdrH - 24);
  ctx.moveTo(hdrX + 28, hdrY + hdrH / 2);
  ctx.lineTo(hdrX + 248, hdrY + hdrH / 2);
  ctx.stroke();
  // Right court lines
  ctx.strokeRect(hdrX + hdrW - 248, hdrY + 24, 220, hdrH - 48);
  ctx.beginPath();
  ctx.moveTo(hdrX + hdrW - 138, hdrY + 24);
  ctx.lineTo(hdrX + hdrW - 138, hdrY + hdrH - 24);
  ctx.moveTo(hdrX + hdrW - 248, hdrY + hdrH / 2);
  ctx.lineTo(hdrX + hdrW - 28, hdrY + hdrH / 2);
  ctx.stroke();

  // Gold accent bar along bottom of header
  ctx.fillStyle = COLORS.gold;
  ctx.fillRect(hdrX, hdrY + hdrH - 10, hdrW, 10);
  ctx.restore();

  // Header typography (centered)
  const centerX = width / 2;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = '#A7F3D0';
  ctx.font = `700 26px ${FONT_DISPLAY}`;
  ctx.fillText('HỘI CẦU LÔNG NGUYỄN CÔNG TRỨ', centerX, hdrY + 52);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 54px ${FONT_DISPLAY}`;
  ctx.fillText(
    fitText(ctx, state.tournamentName.toUpperCase(), hdrW - 160),
    centerX,
    hdrY + 114
  );

  const scopeLabel =
    options.scope === 'ALL'
      ? 'BẢNG THI ĐẤU & SƠ ĐỒ GIẢI — TẤT CẢ NỘI DUNG'
      : `BẢNG THI ĐẤU & SƠ ĐỒ GIẢI — NỘI DUNG ${CATEGORY_LABELS[options.scope].toUpperCase()}`;
  ctx.fillStyle = '#FDE68A';
  ctx.font = `700 28px ${FONT_DISPLAY}`;
  ctx.fillText(scopeLabel, centerX, hdrY + 168);

  const headerQualFmt = state.qualifyingFormat ?? DEFAULT_QUALIFYING_FORMAT;
  const headerFinalFmt = state.finalFormat ?? DEFAULT_FINAL_FORMAT;
  const metaLine = `Khai mạc: ${formatDateFullVi(state.startDate)} · ${state.startTime}    |    ${state.courtsCount} sân thi đấu    |    Vòng loại: ${headerQualFmt.bestOf} ván ${headerQualFmt.pointsPerSet}đ    |    Chung kết: ${headerFinalFmt.bestOf} ván ${headerFinalFmt.pointsPerSet}đ`;
  ctx.fillStyle = '#E2E8F0';
  ctx.font = `600 22px ${FONT_SANS}`;
  ctx.fillText(fitText(ctx, metaLine, hdrW - 120), centerX, hdrY + 212);

  // 3. Draw each Category Block
  let cursorY = headerH + 46;
  ctx.textAlign = 'left';

  for (const cat of categories) {
    const standings = computeGroupStandings(state.pairs, state.matches, cat);
    const groupKeys = Object.keys(standings).sort();
    const catPairs = state.pairs.filter((p) => p.category === cat);
    const catMatches = [...state.matches]
      .filter((m) => m.category === cat)
      .sort(compareMatchDateTime);

    // Category heading strip
    drawRoundRect(ctx, padX, cursorY, contentWidth, 54, 14);
    ctx.fillStyle = '#E6F4EF';
    ctx.fill();
    ctx.fillStyle = COLORS.emerald;
    ctx.fillRect(padX, cursorY + 8, 8, 38);

    ctx.fillStyle = COLORS.headerDark;
    ctx.font = `800 28px ${FONT_DISPLAY}`;
    ctx.textAlign = 'left';
    ctx.fillText(`NỘI DUNG: ${CATEGORY_LABELS[cat].toUpperCase()}`, padX + 26, cursorY + 28);

    ctx.fillStyle = COLORS.muted;
    ctx.font = `600 20px ${FONT_MONO}`;
    ctx.textAlign = 'right';
    ctx.fillText(
      `${catPairs.length} cặp đấu · ${groupKeys.length} bảng · ${catMatches.length} trận`,
      padX + contentWidth - 24,
      cursorY + 28
    );
    ctx.textAlign = 'left';
    cursorY += 72;

    // --- SECTION A: GROUPS & PAIRINGS ---
    if (options.showGroups) {
      ctx.fillStyle = COLORS.ink;
      ctx.font = `800 23px ${FONT_DISPLAY}`;
      ctx.fillText('1. BẢNG CHIA CẶP & XẾP HẠNG', padX, cursorY + 14);
      cursorY += 42;

      if (groupKeys.length === 0) {
        drawRoundRect(ctx, padX, cursorY, contentWidth, 64, 12);
        ctx.fillStyle = COLORS.cardBg;
        ctx.fill();
        ctx.strokeStyle = COLORS.border;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = COLORS.muted;
        ctx.font = `500 20px ${FONT_SANS}`;
        ctx.textAlign = 'center';
        ctx.fillText('Chưa bốc thăm chia bảng cho nội dung này.', padX + contentWidth / 2, cursorY + 32);
        ctx.textAlign = 'left';
        cursorY += 84;
      } else {
        const cols =
          options.orientation === 'landscape' && groupKeys.length >= 3
            ? 3
            : Math.min(2, groupKeys.length);
        const gap = 28;
        const cardW = (contentWidth - gap * (cols - 1)) / cols;
        const totalRows = Math.ceil(groupKeys.length / cols);

        for (let r = 0; r < totalRows; r++) {
          let rowMaxPairs = 0;
          for (let c = 0; c < cols; c++) {
            const gk = groupKeys[r * cols + c];
            if (gk) rowMaxPairs = Math.max(rowMaxPairs, standings[gk].length);
          }
          const cardH = 54 + 38 + Math.max(1, rowMaxPairs) * 52 + 14;

          for (let c = 0; c < cols; c++) {
            const gKey = groupKeys[r * cols + c];
            if (!gKey) continue;
            const rows = standings[gKey];
            const cardX = padX + c * (cardW + gap);
            const cardY = cursorY;

            // Card container
            drawRoundRect(ctx, cardX, cardY, cardW, cardH, 16);
            ctx.fillStyle = COLORS.cardBg;
            ctx.fill();
            ctx.strokeStyle = COLORS.border;
            ctx.lineWidth = 2;
            ctx.stroke();

            // Group header bar
            ctx.save();
            drawRoundRect(ctx, cardX, cardY, cardW, cardH, 16);
            ctx.clip();
            ctx.fillStyle = COLORS.emerald;
            ctx.fillRect(cardX, cardY, cardW, 54);
            ctx.restore();

            ctx.fillStyle = '#FFFFFF';
            ctx.font = `800 24px ${FONT_DISPLAY}`;
            ctx.textAlign = 'left';
            ctx.fillText(`BẢNG ${gKey}`, cardX + 20, cardY + 28);

            ctx.fillStyle = '#D1FAE5';
            ctx.font = `600 18px ${FONT_MONO}`;
            ctx.textAlign = 'right';
            ctx.fillText(`${rows.length} cặp đấu`, cardX + cardW - 20, cardY + 28);

            // Table column headers
            const colHeadY = cardY + 74;
            ctx.fillStyle = '#F8FAFC';
            ctx.fillRect(cardX + 2, cardY + 54, cardW - 4, 36);
            ctx.strokeStyle = COLORS.lineSoft;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(cardX, cardY + 90);
            ctx.lineTo(cardX + cardW, cardY + 90);
            ctx.stroke();

            ctx.fillStyle = COLORS.muted;
            ctx.font = `700 16px ${FONT_SANS}`;
            ctx.textAlign = 'left';
            ctx.fillText('#', cardX + 18, colHeadY);
            ctx.fillText('Cặp vận động viên', cardX + 54, colHeadY);
            ctx.textAlign = 'center';
            ctx.fillText('Trận', cardX + cardW - 148, colHeadY);
            ctx.fillText('T–B', cardX + cardW - 92, colHeadY);
            ctx.fillText('Điểm', cardX + cardW - 36, colHeadY);

            // Rows
            rows.forEach((row, idx) => {
              const rowY = cardY + 90 + idx * 52;

              if (!options.blankScoresForWall && idx < 2) {
                ctx.fillStyle = '#F0FDF4';
                ctx.fillRect(cardX + 2, rowY, cardW - 4, 52);
              } else if (options.blankScoresForWall && idx % 2 === 1) {
                ctx.fillStyle = '#F8FAFC';
                ctx.fillRect(cardX + 2, rowY, cardW - 4, 52);
              }
              if (idx > 0) {
                ctx.strokeStyle = COLORS.lineSoft;
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(cardX + 14, rowY);
                ctx.lineTo(cardX + cardW - 14, rowY);
                ctx.stroke();
              }

              const midY = rowY + 26;
              ctx.fillStyle = !options.blankScoresForWall && idx < 2 ? COLORS.emerald : COLORS.muted;
              ctx.font = `700 18px ${FONT_MONO}`;
              ctx.textAlign = 'left';
              ctx.fillText(String(idx + 1), cardX + 18, midY);

              const nameMaxW = cardW - 236;
              ctx.fillStyle = COLORS.ink;
              ctx.font = `700 19px ${FONT_SANS}`;
              ctx.fillText(fitText(ctx, row.pairName, nameMaxW), cardX + 54, midY);

              ctx.textAlign = 'center';

              if (options.blankScoresForWall) {
                // Clean empty rounded write-in boxes for Trận, T–B, Điểm
                const boxes: Array<[number, number]> = [
                  [cardX + cardW - 169, 42],
                  [cardX + cardW - 119, 54],
                  [cardX + cardW - 59, 46],
                ];
                for (const [bx, bw] of boxes) {
                  drawRoundRect(ctx, bx, rowY + 10, bw, 32, 6);
                  ctx.fillStyle = '#FFFFFF';
                  ctx.fill();
                  ctx.strokeStyle = COLORS.border;
                  ctx.lineWidth = 1.5;
                  ctx.stroke();
                }
              } else {
                ctx.fillStyle = COLORS.ink;
                ctx.font = `600 17px ${FONT_MONO}`;
                ctx.fillText(String(row.played), cardX + cardW - 148, midY);
                ctx.fillText(`${row.won}–${row.lost}`, cardX + cardW - 92, midY);

                ctx.fillStyle = COLORS.ink;
                ctx.font = `800 19px ${FONT_MONO}`;
                ctx.fillText(String(row.matchPoints), cardX + cardW - 36, midY);
              }
            });
            ctx.textAlign = 'left';
          }

          cursorY += cardH + 24;
        }
      }
    }

    // --- SECTION B: 3-GROUP CROSS-PLAYOFF + 3-TEAM FINAL ROUND-ROBIN OR KNOCKOUT BRACKET ---
    if (options.showBracket) {
      const playoffMatches = catMatches
        .filter((m) => m.stage === 'playoff')
        .sort((a, b) => a.order - b.order);
      const finalRrMatches = catMatches
        .filter((m) => m.stage === 'final_round_robin')
        .sort((a, b) => a.order - b.order);
      const isThreeGroupFinalRr =
        groupKeys.length === 3 || playoffMatches.length > 0 || finalRrMatches.length > 0;

      if (isThreeGroupFinalRr) {
        ctx.fillStyle = COLORS.ink;
        ctx.font = `800 23px ${FONT_DISPLAY}`;
        ctx.textAlign = 'left';
        ctx.fillText(
          '2. LOẠI CHÉO 3 BẢNG (1A–2B · 1B–2C · 1C–2A) → VÒNG TRÒN CHUNG KẾT 3 ĐỘI',
          padX,
          cursorY + 14
        );
        cursorY += 42;

        // 2A. 3 Cross-Playoff Match Cards
        const qualFmt = state.qualifyingFormat ?? DEFAULT_QUALIFYING_FORMAT;
        const formatSlotScore = (m: Match, side: 'A' | 'B'): string => {
          if (options.blankScoresForWall || m.status === 'scheduled') return '';
          if (m.sets.length === 1) return String(side === 'A' ? m.sets[0].a : m.sets[0].b);
          return String(side === 'A' ? m.setsWonA : m.setsWonB);
        };
        const makeMeta = (m: Match): string => {
          const dt = m.scheduledDate ? `${formatDateShortVi(m.scheduledDate)} · ` : '';
          return `${dt}${m.scheduledTime} · Sân ${m.court}`;
        };

        const defaultCrossSlots: BracketSlot[] = [
          {
            label: 'LOẠI CHÉO 1 (1A–2B)',
            teamA: 'Nhất Bảng A',
            teamB: 'Nhì Bảng B',
            scoreA: '',
            scoreB: '',
            meta: `${qualFmt.bestOf} ván · ${qualFmt.pointsPerSet}đ`,
          },
          {
            label: 'LOẠI CHÉO 2 (1B–2C)',
            teamA: 'Nhất Bảng B',
            teamB: 'Nhì Bảng C',
            scoreA: '',
            scoreB: '',
            meta: `${qualFmt.bestOf} ván · ${qualFmt.pointsPerSet}đ`,
          },
          {
            label: 'LOẠI CHÉO 3 (1C–2A)',
            teamA: 'Nhất Bảng C',
            teamB: 'Nhì Bảng A',
            scoreA: '',
            scoreB: '',
            meta: `${qualFmt.bestOf} ván · ${qualFmt.pointsPerSet}đ`,
          },
        ];

        const crossSlots: BracketSlot[] = defaultCrossSlots.map((fallback, idx) => {
          const m = playoffMatches[idx];
          if (!m) return fallback;
          return {
            label: m.stageLabel.toUpperCase(),
            teamA: m.pairAName,
            teamB: m.pairBName,
            scoreA: formatSlotScore(m, 'A'),
            scoreB: formatSlotScore(m, 'B'),
            meta: makeMeta(m),
            winnerSide:
              !options.blankScoresForWall && m.status === 'completed'
                ? m.winnerId === m.pairAId
                  ? 'A'
                  : m.winnerId === m.pairBId
                    ? 'B'
                    : null
                : null,
          };
        });

        const poGap = 24;
        const poW = (contentWidth - poGap * 2) / 3;
        const poH = 132;

        crossSlots.forEach((slot, idx) => {
          const x = padX + idx * (poW + poGap);
          const y = cursorY;

          drawRoundRect(ctx, x, y, poW, poH, 14);
          ctx.fillStyle = '#F8FAFC';
          ctx.fill();
          ctx.strokeStyle = COLORS.emerald;
          ctx.lineWidth = 2;
          ctx.stroke();

          ctx.fillStyle = COLORS.emerald;
          ctx.font = `800 15px ${FONT_DISPLAY}`;
          ctx.textAlign = 'left';
          ctx.fillText(slot.label, x + 16, y + 21);

          ctx.fillStyle = COLORS.muted;
          ctx.font = `600 13px ${FONT_MONO}`;
          ctx.textAlign = 'right';
          ctx.fillText(fitText(ctx, slot.meta, poW - 190), x + poW - 14, y + 21);

          ctx.strokeStyle = COLORS.lineSoft;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(x + 12, y + 36);
          ctx.lineTo(x + poW - 12, y + 36);
          ctx.stroke();

          const rowH = (poH - 38) / 2;
          const midA = y + 38 + rowH / 2;
          const midB = y + 38 + rowH + rowH / 2;

          ctx.fillStyle = slot.winnerSide === 'A' ? COLORS.emerald : COLORS.ink;
          ctx.font = `${slot.winnerSide === 'A' ? '800' : '600'} 18px ${FONT_SANS}`;
          ctx.textAlign = 'left';
          ctx.fillText(fitText(ctx, slot.teamA, poW - 84), x + 16, midA);

          drawRoundRect(ctx, x + poW - 58, y + 43, 44, rowH - 10, 7);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();
          ctx.strokeStyle = COLORS.border;
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.fillStyle = COLORS.ink;
          ctx.font = `800 18px ${FONT_MONO}`;
          ctx.textAlign = 'center';
          ctx.fillText(slot.scoreA, x + poW - 36, midA);

          ctx.strokeStyle = COLORS.lineSoft;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x + 14, y + 38 + rowH);
          ctx.lineTo(x + poW - 14, y + 38 + rowH);
          ctx.stroke();

          ctx.fillStyle = slot.winnerSide === 'B' ? COLORS.emerald : COLORS.ink;
          ctx.font = `${slot.winnerSide === 'B' ? '800' : '600'} 18px ${FONT_SANS}`;
          ctx.textAlign = 'left';
          ctx.fillText(fitText(ctx, slot.teamB, poW - 84), x + 16, midB);

          drawRoundRect(ctx, x + poW - 58, y + 38 + rowH + 5, 44, rowH - 10, 7);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();
          ctx.strokeStyle = COLORS.border;
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.fillStyle = COLORS.ink;
          ctx.font = `800 18px ${FONT_MONO}`;
          ctx.textAlign = 'center';
          ctx.fillText(slot.scoreB, x + poW - 36, midB);

          // Downward connector stem to Final Round-Robin table
          const cx = x + poW / 2;
          ctx.strokeStyle = COLORS.gold;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(cx, y + poH);
          ctx.lineTo(cx, y + poH + 28);
          ctx.stroke();
          ctx.fillStyle = COLORS.gold;
          ctx.beginPath();
          ctx.moveTo(cx - 7, y + poH + 22);
          ctx.lineTo(cx + 7, y + poH + 22);
          ctx.lineTo(cx, y + poH + 33);
          ctx.closePath();
          ctx.fill();
        });
        ctx.textAlign = 'left';

        cursorY += poH + 34;

        // 2B. 3-Team Final Round-Robin Standings Table
        const rrStandings = computeFinalRoundRobinStandings(state.pairs, state.matches, cat);
        const displayRows: Array<{
          label: string;
          played: number;
          won: number;
          lost: number;
          matchPoints: number;
        }> =
          rrStandings.length > 0
            ? rrStandings.map((r) => ({
                label: r.pairName,
                played: r.played,
                won: r.won,
                lost: r.lost,
                matchPoints: r.matchPoints,
              }))
            : [
                { label: 'Thắng Loại chéo 1 (1A–2B)', played: 0, won: 0, lost: 0, matchPoints: 0 },
                { label: 'Thắng Loại chéo 2 (1B–2C)', played: 0, won: 0, lost: 0, matchPoints: 0 },
                { label: 'Thắng Loại chéo 3 (1C–2A)', played: 0, won: 0, lost: 0, matchPoints: 0 },
              ];

        const tableH = 54 + 36 + displayRows.length * 52 + 12;
        const cardX = padX;
        const cardY = cursorY;
        const cardW = contentWidth;

        drawRoundRect(ctx, cardX, cardY, cardW, tableH, 16);
        ctx.fillStyle = COLORS.cardBg;
        ctx.fill();
        ctx.strokeStyle = COLORS.gold;
        ctx.lineWidth = 2.5;
        ctx.stroke();

        ctx.save();
        drawRoundRect(ctx, cardX, cardY, cardW, tableH, 16);
        ctx.clip();
        ctx.fillStyle = '#B45309';
        ctx.fillRect(cardX, cardY, cardW, 54);
        ctx.restore();

        ctx.fillStyle = '#FFFFFF';
        ctx.font = `800 23px ${FONT_DISPLAY}`;
        ctx.textAlign = 'left';
        ctx.fillText('VÒNG TRÒN CHUNG KẾT 3 ĐỘI (TÍNH ĐIỂM NHẤT – NHÌ – BA)', cardX + 22, cardY + 28);

        ctx.fillStyle = '#FDE68A';
        ctx.font = `600 17px ${FONT_MONO}`;
        ctx.textAlign = 'right';
        ctx.fillText('3 đội thắng · Đấu vòng tròn 3 trận', cardX + cardW - 22, cardY + 28);

        const colHeadY = cardY + 72;
        ctx.fillStyle = '#FFFBEB';
        ctx.fillRect(cardX + 2, cardY + 54, cardW - 4, 36);
        ctx.strokeStyle = COLORS.lineSoft;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(cardX, cardY + 90);
        ctx.lineTo(cardX + cardW, cardY + 90);
        ctx.stroke();

        ctx.fillStyle = COLORS.muted;
        ctx.font = `700 16px ${FONT_SANS}`;
        ctx.textAlign = 'left';
        ctx.fillText('#', cardX + 20, colHeadY);
        ctx.fillText('Cặp vận động viên', cardX + 76, colHeadY);
        ctx.textAlign = 'center';
        ctx.fillText('Trận', cardX + cardW - 208, colHeadY);
        ctx.fillText('T–B', cardX + cardW - 128, colHeadY);
        ctx.fillText('Điểm', cardX + cardW - 48, colHeadY);

        displayRows.forEach((row, idx) => {
          const rowY = cardY + 90 + idx * 52;
          if (!options.blankScoresForWall && idx < 3 && rrStandings.length > 0) {
            ctx.fillStyle = idx === 0 ? '#FEF3C7' : idx === 1 ? '#F1F5F9' : '#FFF7ED';
            ctx.fillRect(cardX + 2, rowY, cardW - 4, 52);
          } else if (idx % 2 === 1) {
            ctx.fillStyle = '#F8FAFC';
            ctx.fillRect(cardX + 2, rowY, cardW - 4, 52);
          }
          if (idx > 0) {
            ctx.strokeStyle = COLORS.lineSoft;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(cardX + 14, rowY);
            ctx.lineTo(cardX + cardW - 14, rowY);
            ctx.stroke();
          }

          const midY = rowY + 26;
          ctx.fillStyle = !options.blankScoresForWall && idx < 3 ? '#B45309' : COLORS.muted;
          ctx.font = `700 18px ${FONT_MONO}`;
          ctx.textAlign = 'left';
          ctx.fillText(String(idx + 1), cardX + 20, midY);

          const nameMaxW = cardW - 340;
          ctx.fillStyle = COLORS.ink;
          ctx.font = `700 19px ${FONT_SANS}`;
          ctx.fillText(fitText(ctx, row.label, nameMaxW), cardX + 76, midY);

          ctx.textAlign = 'center';
          if (options.blankScoresForWall || rrStandings.length === 0) {
            const boxes: Array<[number, number]> = [
              [cardX + cardW - 234, 52],
              [cardX + cardW - 162, 68],
              [cardX + cardW - 76, 56],
            ];
            for (const [bx, bw] of boxes) {
              drawRoundRect(ctx, bx, rowY + 10, bw, 32, 6);
              ctx.fillStyle = '#FFFFFF';
              ctx.fill();
              ctx.strokeStyle = COLORS.border;
              ctx.lineWidth = 1.5;
              ctx.stroke();
            }
          } else {
            ctx.fillStyle = COLORS.ink;
            ctx.font = `600 17px ${FONT_MONO}`;
            ctx.fillText(String(row.played), cardX + cardW - 208, midY);
            ctx.fillText(`${row.won}–${row.lost}`, cardX + cardW - 128, midY);
            ctx.font = `800 19px ${FONT_MONO}`;
            ctx.fillText(String(row.matchPoints), cardX + cardW - 48, midY);
          }
        });

        cursorY += tableH + 22;

        // 2C. Podium row: Hạng Nhất · Hạng Nhì · Hạng Ba
        const podiumH = 128;
        const podiumGap = 24;
        const podiumW = (contentWidth - podiumGap * 2) / 3;
        const allRrFinished =
          finalRrMatches.length > 0 && finalRrMatches.every((m) => m.status === 'completed');

        const podiumItems = [
          {
            title: 'HẠNG NHẤT (VÔ ĐỊCH)',
            fill: COLORS.goldSoft,
            border: COLORS.gold,
            titleColor: '#92400E',
            winner: !options.blankScoresForWall && allRrFinished ? rrStandings[0]?.pairName ?? '' : '',
          },
          {
            title: 'HẠNG NHÌ',
            fill: '#F1F5F9',
            border: '#64748B',
            titleColor: '#334155',
            winner: !options.blankScoresForWall && allRrFinished ? rrStandings[1]?.pairName ?? '' : '',
          },
          {
            title: 'HẠNG BA',
            fill: '#FFEDD5',
            border: '#C2410C',
            titleColor: '#9A3412',
            winner: !options.blankScoresForWall && allRrFinished ? rrStandings[2]?.pairName ?? '' : '',
          },
        ];

        podiumItems.forEach((item, pIdx) => {
          const px = padX + pIdx * (podiumW + podiumGap);
          const py = cursorY;

          drawRoundRect(ctx, px, py, podiumW, podiumH, 16);
          ctx.fillStyle = item.fill;
          ctx.fill();
          ctx.strokeStyle = item.border;
          ctx.lineWidth = 2.5;
          ctx.stroke();

          ctx.textAlign = 'center';
          ctx.fillStyle = item.titleColor;
          ctx.font = `800 18px ${FONT_DISPLAY}`;
          ctx.fillText(item.title, px + podiumW / 2, py + 30);

          if (item.winner) {
            ctx.fillStyle = COLORS.ink;
            ctx.font = `800 22px ${FONT_DISPLAY}`;
            ctx.fillText(fitText(ctx, item.winner, podiumW - 36), px + podiumW / 2, py + 82);
          } else {
            drawRoundRect(ctx, px + 18, py + 50, podiumW - 36, podiumH - 66, 10);
            ctx.fillStyle = '#FFFFFF';
            ctx.fill();
            ctx.strokeStyle = item.border;
            ctx.lineWidth = 1.5;
            ctx.stroke();
          }
        });
        ctx.textAlign = 'left';

        cursorY += podiumH + 28;
      } else {
      ctx.fillStyle = COLORS.ink;
      ctx.font = `800 23px ${FONT_DISPLAY}`;
      ctx.textAlign = 'left';
      ctx.fillText('2. SƠ ĐỒ VÒNG LOẠI TRỰC TIẾP', padX, cursorY + 14);
      cursorY += 42;

      const bracket = resolveCategoryBracket(
        state,
        cat,
        standings,
        options.blankScoresForWall
      );
      const hasSemis = bracket.semis.length === 2;
      const areaH = hasSemis ? 316 : 180;

      // Bracket backdrop panel
      drawRoundRect(ctx, padX, cursorY, contentWidth, areaH, 18);
      ctx.fillStyle = COLORS.cardBg;
      ctx.fill();
      ctx.strokeStyle = COLORS.border;
      ctx.lineWidth = 2;
      ctx.stroke();

      const innerPad = 36;
      const innerW = contentWidth - innerPad * 2;

      const drawMatchNode = (
        slot: BracketSlot,
        x: number,
        y: number,
        w: number,
        h: number,
        isFinal = false
      ) => {
        drawRoundRect(ctx, x, y, w, h, 14);
        ctx.fillStyle = isFinal ? '#FFFBEB' : '#F8FAFC';
        ctx.fill();
        ctx.strokeStyle = isFinal ? COLORS.gold : COLORS.emerald;
        ctx.lineWidth = isFinal ? 3 : 2;
        ctx.stroke();

        // Top mini header
        ctx.fillStyle = isFinal ? COLORS.gold : COLORS.emerald;
        ctx.font = `800 15px ${FONT_DISPLAY}`;
        ctx.textAlign = 'left';
        ctx.fillText(slot.label, x + 16, y + 20);

        ctx.fillStyle = COLORS.muted;
        ctx.font = `600 14px ${FONT_MONO}`;
        ctx.textAlign = 'right';
        ctx.fillText(fitText(ctx, slot.meta, w - 150), x + w - 16, y + 20);

        // Divider under header
        ctx.strokeStyle = isFinal ? '#FDE68A' : COLORS.lineSoft;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x + 12, y + 34);
        ctx.lineTo(x + w - 12, y + 34);
        ctx.stroke();

        // Row A
        const rowH = (h - 36) / 2;
        const midA = y + 36 + rowH / 2;
        const midB = y + 36 + rowH + rowH / 2;

        ctx.fillStyle = slot.winnerSide === 'A' ? COLORS.emerald : COLORS.ink;
        ctx.font = `${slot.winnerSide === 'A' ? '800' : '600'} 18px ${FONT_SANS}`;
        ctx.textAlign = 'left';
        ctx.fillText(fitText(ctx, slot.teamA, w - 82), x + 16, midA);

        // Score box A
        drawRoundRect(ctx, x + w - 58, y + 40, 44, rowH - 8, 7);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.strokeStyle = COLORS.border;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = COLORS.ink;
        ctx.font = `800 18px ${FONT_MONO}`;
        ctx.textAlign = 'center';
        ctx.fillText(slot.scoreA, x + w - 36, midA);

        // Middle divider
        ctx.strokeStyle = COLORS.lineSoft;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x + 14, y + 36 + rowH);
        ctx.lineTo(x + w - 14, y + 36 + rowH);
        ctx.stroke();

        // Row B
        ctx.fillStyle = slot.winnerSide === 'B' ? COLORS.emerald : COLORS.ink;
        ctx.font = `${slot.winnerSide === 'B' ? '800' : '600'} 18px ${FONT_SANS}`;
        ctx.textAlign = 'left';
        ctx.fillText(fitText(ctx, slot.teamB, w - 82), x + 16, midB);

        // Score box B
        drawRoundRect(ctx, x + w - 58, y + 36 + rowH + 4, 44, rowH - 8, 7);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.strokeStyle = COLORS.border;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = COLORS.ink;
        ctx.font = `800 18px ${FONT_MONO}`;
        ctx.textAlign = 'center';
        ctx.fillText(slot.scoreB, x + w - 36, midB);
        ctx.textAlign = 'left';
      };

      const drawChampionBox = (x: number, y: number, w: number, h: number) => {
        drawRoundRect(ctx, x, y, w, h, 16);
        ctx.fillStyle = COLORS.goldSoft;
        ctx.fill();
        ctx.strokeStyle = COLORS.gold;
        ctx.lineWidth = 3;
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.fillStyle = '#92400E';
        ctx.font = `800 18px ${FONT_DISPLAY}`;
        ctx.fillText('VÔ ĐỊCH', x + w / 2, y + 30);

        if (bracket.champion) {
          ctx.fillStyle = COLORS.ink;
          ctx.font = `800 22px ${FONT_DISPLAY}`;
          ctx.fillText(fitText(ctx, bracket.champion, w - 32), x + w / 2, y + h / 2 + 12);
        } else {
          drawRoundRect(ctx, x + 16, y + 48, w - 32, h - 62, 10);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();
          ctx.strokeStyle = '#F59E0B';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
        ctx.textAlign = 'left';
      };

      if (hasSemis) {
        const gapX = 64;
        const semiW = Math.floor((innerW - gapX * 2) * 0.36);
        const finalW = Math.floor((innerW - gapX * 2) * 0.36);
        const champW = innerW - semiW - finalW - gapX * 2;

        const nodeH = 118;
        const semiX = padX + innerPad;
        const semi1Y = cursorY + 28;
        const semi2Y = cursorY + areaH - 28 - nodeH;

        const finalX = semiX + semiW + gapX;
        const finalY = cursorY + (areaH - nodeH) / 2;

        const champX = finalX + finalW + gapX;
        const champH = 114;
        const champY = cursorY + (areaH - champH) / 2;

        // Connector lines: Semi 1 & Semi 2 -> Final
        const s1MidY = semi1Y + nodeH / 2;
        const s2MidY = semi2Y + nodeH / 2;
        const fMidY = finalY + nodeH / 2;
        const joinX = semiX + semiW + gapX / 2;

        ctx.strokeStyle = COLORS.emerald;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(semiX + semiW, s1MidY);
        ctx.lineTo(joinX, s1MidY);
        ctx.lineTo(joinX, s2MidY);
        ctx.lineTo(semiX + semiW, s2MidY);
        ctx.moveTo(joinX, fMidY);
        ctx.lineTo(finalX, fMidY);
        ctx.stroke();

        // Connector line: Final -> Champion
        ctx.strokeStyle = COLORS.gold;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(finalX + finalW, fMidY);
        ctx.lineTo(champX, fMidY);
        ctx.stroke();

        drawMatchNode(bracket.semis[0], semiX, semi1Y, semiW, nodeH, false);
        drawMatchNode(bracket.semis[1], semiX, semi2Y, semiW, nodeH, false);
        drawMatchNode(bracket.final, finalX, finalY, finalW, nodeH, true);
        drawChampionBox(champX, champY, champW, champH);
      } else {
        const gapX = 72;
        const finalW = Math.floor((innerW - gapX) * 0.58);
        const champW = innerW - finalW - gapX;
        const nodeH = 122;
        const finalX = padX + innerPad;
        const finalY = cursorY + (areaH - nodeH) / 2;
        const champX = finalX + finalW + gapX;
        const champY = finalY;

        ctx.strokeStyle = COLORS.gold;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(finalX + finalW, finalY + nodeH / 2);
        ctx.lineTo(champX, finalY + nodeH / 2);
        ctx.stroke();

        drawMatchNode(bracket.final, finalX, finalY, finalW, nodeH, true);
        drawChampionBox(champX, champY, champW, nodeH);
      }

      cursorY += areaH + 28;
      }
    }

    // --- SECTION C: COURT SCHEDULE TABLE ---
    if (options.showSchedule) {
      ctx.fillStyle = COLORS.ink;
      ctx.font = `800 23px ${FONT_DISPLAY}`;
      ctx.textAlign = 'left';
      ctx.fillText('3. LỊCH THI ĐẤU TRÊN SÂN', padX, cursorY + 14);
      cursorY += 42;

      if (catMatches.length === 0) {
        drawRoundRect(ctx, padX, cursorY, contentWidth, 64, 12);
        ctx.fillStyle = COLORS.cardBg;
        ctx.fill();
        ctx.strokeStyle = COLORS.border;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = COLORS.muted;
        ctx.font = `500 20px ${FONT_SANS}`;
        ctx.textAlign = 'center';
        ctx.fillText('Chưa có lịch thi đấu cho nội dung này.', padX + contentWidth / 2, cursorY + 32);
        ctx.textAlign = 'left';
        cursorY += 80;
      } else {
        const twoCols = contentWidth >= 1900 && catMatches.length > 8;
        const colGap = 24;
        const tableW = twoCols ? (contentWidth - colGap) / 2 : contentWidth;
        const splitIdx = twoCols ? Math.ceil(catMatches.length / 2) : catMatches.length;
        const chunks = twoCols
          ? [catMatches.slice(0, splitIdx), catMatches.slice(splitIdx)]
          : [catMatches];

        const maxRows = Math.max(...chunks.map((c) => c.length));
        const tableH = 44 + maxRows * 46;

        chunks.forEach((chunk, chunkIdx) => {
          const tx = padX + chunkIdx * (tableW + colGap);
          const ty = cursorY;
          const localH = 44 + chunk.length * 46;

          drawRoundRect(ctx, tx, ty, tableW, localH, 14);
          ctx.fillStyle = COLORS.cardBg;
          ctx.fill();
          ctx.strokeStyle = COLORS.border;
          ctx.lineWidth = 2;
          ctx.stroke();

          // Header row
          ctx.save();
          drawRoundRect(ctx, tx, ty, tableW, localH, 14);
          ctx.clip();
          ctx.fillStyle = '#0F172A';
          ctx.fillRect(tx, ty, tableW, 44);
          ctx.restore();

          ctx.fillStyle = '#FFFFFF';
          ctx.font = `700 16px ${FONT_SANS}`;
          ctx.textAlign = 'left';
          ctx.fillText('Ngày · Giờ', tx + 16, ty + 23);
          ctx.fillText('Sân', tx + 178, ty + 23);
          ctx.fillText('Vòng', tx + 244, ty + 23);
          ctx.fillText('Cặp thi đấu', tx + 356, ty + 23);
          ctx.textAlign = 'center';
          ctx.fillText('Tỉ số', tx + tableW - 90, ty + 23);

          chunk.forEach((m, rIdx) => {
            const ry = ty + 44 + rIdx * 46;
            if (rIdx % 2 === 1) {
              ctx.fillStyle = '#F8FAFC';
              ctx.fillRect(tx + 2, ry, tableW - 4, 46);
            }
            if (rIdx > 0) {
              ctx.strokeStyle = COLORS.lineSoft;
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(tx + 12, ry);
              ctx.lineTo(tx + tableW - 12, ry);
              ctx.stroke();
            }

            const my = ry + 23;
            const dateStr = m.scheduledDate ? `${formatDateShortVi(m.scheduledDate)} ` : '';
            ctx.fillStyle = COLORS.ink;
            ctx.font = `700 16px ${FONT_MONO}`;
            ctx.textAlign = 'left';
            ctx.fillText(`${dateStr}${m.scheduledTime}`, tx + 16, my);

            ctx.fillStyle = COLORS.emerald;
            ctx.font = `700 16px ${FONT_SANS}`;
            ctx.fillText(`Sân ${m.court}`, tx + 178, my);

            ctx.fillStyle = COLORS.muted;
            ctx.font = `600 15px ${FONT_SANS}`;
            ctx.fillText(fitText(ctx, m.stageLabel, 104), tx + 244, my);

            const scoreText = formatMatchScoreForPoster(m, options.blankScoresForWall);
            const scoreReserve = 188;
            const pairMaxW = Math.max(180, tableW - 356 - scoreReserve);
            ctx.fillStyle = COLORS.ink;
            ctx.font = `600 17px ${FONT_SANS}`;
            ctx.fillText(
              fitText(ctx, `${m.pairAName}  vs  ${m.pairBName}`, pairMaxW),
              tx + 356,
              my
            );

            if (scoreText === '____ – ____') {
              // Two clean blank boxes separated by dash for handwriting match score
              drawRoundRect(ctx, tx + tableW - 168, ry + 7, 66, 32, 6);
              ctx.fillStyle = '#FFFFFF';
              ctx.fill();
              ctx.strokeStyle = COLORS.border;
              ctx.lineWidth = 1.5;
              ctx.stroke();

              ctx.fillStyle = COLORS.subtle;
              ctx.font = `700 16px ${FONT_MONO}`;
              ctx.textAlign = 'center';
              ctx.fillText('–', tx + tableW - 90, my);

              drawRoundRect(ctx, tx + tableW - 78, ry + 7, 66, 32, 6);
              ctx.fillStyle = '#FFFFFF';
              ctx.fill();
              ctx.strokeStyle = COLORS.border;
              ctx.lineWidth = 1.5;
              ctx.stroke();
            } else {
              ctx.fillStyle = COLORS.emerald;
              ctx.font = `700 16px ${FONT_MONO}`;
              ctx.textAlign = 'right';
              ctx.fillText(scoreText, tx + tableW - 18, my);
            }
          });
          ctx.textAlign = 'left';
        });

        cursorY += tableH + 26;
      }
    }

    cursorY += 22;
  }

  // 4. Footer
  const footerY = height - 66;
  ctx.strokeStyle = COLORS.lineSoft;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padX, footerY - 22);
  ctx.lineTo(width - padX, footerY - 22);
  ctx.stroke();

  const now = new Date();
  const timestamp = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} · ${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
  ctx.fillStyle = COLORS.muted;
  ctx.font = `600 18px ${FONT_SANS}`;
  ctx.textAlign = 'left';
  ctx.fillText('Hội cầu lông Nguyễn Công Trứ · Bảng thi đấu dán trên sân', padX, footerY + 4);
  ctx.textAlign = 'right';
  ctx.font = `600 18px ${FONT_MONO}`;
  ctx.fillText(`Xuất lúc ${timestamp}`, width - padX, footerY + 4);

  return canvas;
}
