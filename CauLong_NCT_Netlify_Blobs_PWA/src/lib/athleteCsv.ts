import type { Athlete, Category, Gender, SkillTier } from '../types';
import {
  canAthletePlayCategory,
  resolveAthleteTier,
  skillToTier,
  TIER_DEFAULT_SKILL,
} from './tournamentEngine';

export interface ParsedAthleteImport {
  valid: Array<Omit<Athlete, 'id'>>;
  errors: Array<{ line: number; reason: string }>;
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

function escapeCsvCell(value: string): string {
  const safe = FORMULA_PREFIX.test(value) ? `'${value}` : value;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildAthletesCsv(athletes: Athlete[]): string {
  const header = [
    'Họ tên',
    'Giới tính',
    'Trình độ',
    'Điểm',
    'Nội dung',
    'Đánh chéo giới',
    'Ghi chú',
  ];
  const rows = athletes.map((a) => {
    const tier = resolveAthleteTier(a);
    return [
      escapeCsvCell(a.name),
      escapeCsvCell(a.gender === 'M' ? 'Nam' : 'Nữ'),
      escapeCsvCell(tier),
      escapeCsvCell(a.skill.toFixed(1)),
      escapeCsvCell(a.categories.join(';')),
      escapeCsvCell(a.crossGenderEligible ? 'Có' : ''),
      escapeCsvCell(a.note ?? ''),
    ].join(',');
  });
  return `\uFEFF${header.join(',')}\r\n${rows.join('\r\n')}\r\n`;
}

export function buildTemplateCsv(): string {
  const header = [
    'Họ tên',
    'Giới tính',
    'Trình độ',
    'Điểm',
    'Nội dung',
    'Đánh chéo giới',
    'Ghi chú',
  ];
  const samples = [
    ['Nguyễn Minh Quân', 'Nam', 'A', '9.0', 'MD;XD', '', 'Đập cầu tốt'],
    ['Trần Gia Bảo', 'Nam', 'E', '4.3', 'MD;WD;XD', 'Có', 'Nam đánh được vị trí Nữ'],
    ['Lê Thảo Nhi', 'Nữ', 'B', '8.0', 'WD;MD;XD', 'Có', 'Nữ đánh được nội dung Nam'],
    ['Phạm Khánh An', 'Nữ', 'F', '3.3', 'WD;XD', '', 'Mới tập chơi'],
  ].map((cols) => cols.map(escapeCsvCell).join(','));
  return `\uFEFF${header.join(',')}\r\n${samples.join('\r\n')}\r\n`;
}

export function triggerTextDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportAthletesCsvFile(athletes: Athlete[]): void {
  const today = new Date().toISOString().slice(0, 10);
  triggerTextDownload(
    `danh-sach-vdv-${today}.csv`,
    buildAthletesCsv(athletes),
    'text/csv;charset=utf-8'
  );
}

export function downloadAthleteTemplateFile(): void {
  triggerTextDownload(
    'mau-nhap-vdv-cau-long.csv',
    buildTemplateCsv(),
    'text/csv;charset=utf-8'
  );
}

function normalizeToken(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

function parseGenderCell(raw: string): Gender | null {
  const norm = normalizeToken(raw);
  if (norm === 'm' || norm === 'nam' || norm === 'male') return 'M';
  if (norm === 'f' || norm === 'nu' || norm === 'female') return 'F';
  return null;
}

function parseTierCell(raw: string): SkillTier | null {
  const cleaned = normalizeToken(raw).replace(/^trinh\s*/, '').replace(/^hang\s*/, '').trim();
  if (cleaned === 'a') return 'A';
  if (cleaned === 'b') return 'B';
  if (cleaned === 'c') return 'C';
  if (cleaned === 'd') return 'D';
  if (cleaned === 'e') return 'E';
  if (cleaned === 'f') return 'F';
  if (cleaned === 'g') return 'G';
  if (cleaned === 'h') return 'H';
  return null;
}

function parseBooleanCell(raw: string): boolean {
  const norm = normalizeToken(raw);
  return (
    norm === 'co' ||
    norm === 'yes' ||
    norm === 'true' ||
    norm === '1' ||
    norm === 'x' ||
    norm === 'cheo' ||
    norm === 'nu' ||
    norm === 'nam'
  );
}

function parseCategoriesCell(
  raw: string,
  gender: Gender,
  crossGenderEligible: boolean
): { categories: Category[]; inferredCross: boolean } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      categories: gender === 'M' ? ['MD', 'XD'] : ['WD', 'XD'],
      inferredCross: crossGenderEligible,
    };
  }
  const tokens = trimmed.split(/[;|,/]+/).map((t) => normalizeToken(t)).filter(Boolean);
  let effectiveCross = crossGenderEligible;
  const set = new Set<Category>();
  for (const t of tokens) {
    if (t === 'md' || t === 'doi nam' || t === 'nam') {
      if (gender === 'F') effectiveCross = true;
      set.add('MD');
    } else if (t === 'wd' || t === 'doi nu' || t === 'nu') {
      if (gender === 'M') effectiveCross = true;
      set.add('WD');
    } else if (t === 'xd' || t === 'doi nam nu' || t === 'nam nu' || t === 'mixed') {
      set.add('XD');
    }
  }
  const validCats = Array.from(set).filter((c) =>
    canAthletePlayCategory({ gender, crossGenderEligible: effectiveCross }, c)
  );
  if (validCats.length === 0) {
    return {
      categories: gender === 'M' ? ['MD', 'XD'] : ['WD', 'XD'],
      inferredCross: effectiveCross,
    };
  }
  return { categories: validCats, inferredCross: effectiveCross };
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function detectDelimiter(sampleLine: string): string {
  if (sampleLine.includes('\t')) return '\t';
  const commas = (sampleLine.match(/,/g) ?? []).length;
  const semis = (sampleLine.match(/;/g) ?? []).length;
  return semis > commas ? ';' : ',';
}

function isHeaderRow(cols: string[]): boolean {
  const first = normalizeToken(cols[0] ?? '');
  return (
    first.includes('ho ten') ||
    first === 'ten' ||
    first === 'name' ||
    first.includes('van dong vien') ||
    first === 'stt'
  );
}

export function parseAthletesInput(rawText: string): ParsedAthleteImport {
  const cleaned = rawText.replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    return { valid: [], errors: [] };
  }

  // Try JSON array format first
  if (cleaned.startsWith('[') || cleaned.startsWith('{')) {
    try {
      const parsed = JSON.parse(cleaned) as unknown;
      const arr = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { athletes?: unknown }).athletes)
          ? (parsed as { athletes: unknown[] }).athletes
          : null;
      if (arr) {
        const valid: Array<Omit<Athlete, 'id'>> = [];
        const errors: Array<{ line: number; reason: string }> = [];
        arr.forEach((item, idx) => {
          if (!item || typeof item !== 'object') {
            errors.push({ line: idx + 1, reason: 'Dòng JSON không hợp lệ.' });
            return;
          }
          const obj = item as Record<string, unknown>;
          const name = typeof obj.name === 'string' ? obj.name.trim() : '';
          if (name.length < 2 || name.length > 60) {
            errors.push({ line: idx + 1, reason: 'Tên VĐV phải từ 2 đến 60 ký tự.' });
            return;
          }
          const gender = parseGenderCell(String(obj.gender ?? 'M')) ?? 'M';
          const parsedTier = parseTierCell(String(obj.tier ?? ''));
          const rawSkill = obj.skill !== undefined ? Number(obj.skill) : NaN;
          const skill =
            Number.isFinite(rawSkill) && rawSkill >= 1 && rawSkill <= 10
              ? Math.round(rawSkill * 10) / 10
              : TIER_DEFAULT_SKILL[parsedTier ?? 'C'];
          const tier = parsedTier ?? skillToTier(skill);
          const rawCross = Boolean(obj.crossGenderEligible);
          const rawCats = Array.isArray(obj.categories)
            ? obj.categories.join(';')
            : String(obj.categories ?? '');
          const { categories, inferredCross } = parseCategoriesCell(rawCats, gender, rawCross);
          const note =
            typeof obj.note === 'string' && obj.note.trim()
              ? obj.note.trim().slice(0, 120)
              : undefined;
          valid.push({
            name,
            gender,
            tier,
            skill,
            categories,
            crossGenderEligible: inferredCross,
            note,
          });
        });
        return { valid, errors };
      }
    } catch {
      // Fall through to CSV/TSV parser
    }
  }

  const lines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return { valid: [], errors: [] };

  const delimiter = detectDelimiter(lines[0]);
  const valid: Array<Omit<Athlete, 'id'>> = [];
  const errors: Array<{ line: number; reason: string }> = [];

  let hasLeadingStt = false;
  let hasCrossColumn = false;
  let startIdx = 0;

  const firstCols = splitDelimitedLine(lines[0], delimiter);
  if (isHeaderRow(firstCols)) {
    hasLeadingStt = normalizeToken(firstCols[0] ?? '') === 'stt';
    const headerCols = hasLeadingStt ? firstCols.slice(1) : firstCols;
    hasCrossColumn = headerCols.some((c) => {
      const n = normalizeToken(c);
      return n.includes('cheo') || n.includes('cross') || n.includes('vi tri');
    });
    startIdx = 1;
  }

  for (let i = startIdx; i < lines.length; i++) {
    const rawCols = splitDelimitedLine(lines[i], delimiter);
    const cols = hasLeadingStt ? rawCols.slice(1) : rawCols;
    const name = (cols[0] ?? '').replace(/^'+/, '').trim();
    if (name.length < 2 || name.length > 60) {
      errors.push({
        line: i + 1,
        reason: `Tên "${name || '(trống)'}" phải từ 2 đến 60 ký tự.`,
      });
      continue;
    }

    const genderRaw = cols[1] ?? '';
    const gender = genderRaw ? parseGenderCell(genderRaw) : 'M';
    if (!gender) {
      errors.push({
        line: i + 1,
        reason: `Giới tính "${genderRaw}" không hợp lệ (dùng Nam/Nữ hoặc M/F).`,
      });
      continue;
    }

    const tierCell = cols[2] ?? '';
    const skillCell = cols[3] ?? '';

    const parsedTier = parseTierCell(tierCell);
    const parsedSkill = skillCell ? Number(skillCell.replace(',', '.')) : NaN;
    const tierFromSkillCell = !parsedTier && skillCell ? parseTierCell(skillCell) : null;

    let skill: number;
    let tier: SkillTier;

    if (Number.isFinite(parsedSkill) && parsedSkill >= 1 && parsedSkill <= 10) {
      skill = Math.round(parsedSkill * 10) / 10;
      tier = parsedTier ?? skillToTier(skill);
    } else if (parsedTier) {
      tier = parsedTier;
      skill = TIER_DEFAULT_SKILL[parsedTier];
    } else if (tierFromSkillCell) {
      tier = tierFromSkillCell;
      skill = TIER_DEFAULT_SKILL[tierFromSkillCell];
    } else {
      const col2Num = tierCell ? Number(tierCell.replace(',', '.')) : NaN;
      if (Number.isFinite(col2Num) && col2Num >= 1 && col2Num <= 10) {
        skill = Math.round(col2Num * 10) / 10;
        tier = skillToTier(skill);
      } else {
        tier = 'C';
        skill = TIER_DEFAULT_SKILL.C;
      }
    }

    // Support both 7-column format (with Đánh chéo giới) and legacy 6-column format
    const useCrossCol = hasCrossColumn || cols.length >= 7;
    const crossCell = useCrossCol ? (cols[5] ?? '') : '';
    const noteCell = useCrossCol ? (cols[6] ?? '') : (cols[5] ?? '');

    const rawCross = parseBooleanCell(crossCell);
    const { categories, inferredCross } = parseCategoriesCell(cols[4] ?? '', gender, rawCross);
    const noteRaw = noteCell.replace(/^'+/, '').trim();
    const note = noteRaw ? noteRaw.slice(0, 120) : undefined;

    valid.push({
      name,
      gender,
      tier,
      skill,
      categories,
      crossGenderEligible: inferredCross,
      note,
    });
  }

  return { valid, errors };
}
