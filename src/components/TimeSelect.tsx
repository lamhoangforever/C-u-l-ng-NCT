interface TimeSelectProps {
  id?: string;
  value: string;
  onChange: (nextTime: string) => void;
  variant?: 'light' | 'dark';
  size?: 'sm' | 'md' | 'lg';
  ariaLabel?: string;
}

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

function parseTimeParts(raw: string): [string, string] {
  const m = /^(\d{1,2}):(\d{1,2})/.exec((raw || '').trim());
  if (!m) return ['08', '00'];
  const hh = Math.max(0, Math.min(23, Number(m[1])));
  const mm = Math.max(0, Math.min(59, Number(m[2])));
  return [String(hh).padStart(2, '0'), String(mm).padStart(2, '0')];
}

/**
 * Custom 24-hour HH:MM selector built with native <select> controls.
 * Avoids Android WebView's native clock dialog where the "OK" button can be
 * clipped off-screen under large system font scaling.
 */
export function TimeSelect({
  id,
  value,
  onChange,
  variant = 'light',
  size = 'md',
  ariaLabel = 'Giờ',
}: TimeSelectProps) {
  const [hour, minute] = parseTimeParts(value);

  const heightCls =
    size === 'sm' ? 'h-8 text-xs' : size === 'lg' ? 'h-12 text-lg' : 'h-10 text-xs';

  const selectCls =
    variant === 'dark'
      ? `${heightCls} px-1.5 rounded-lg bg-emerald-900 border border-emerald-700 text-white font-mono font-semibold tabular-nums focus:outline-none focus:border-emerald-400`
      : `${heightCls} flex-1 min-w-0 px-2 rounded-xl border border-slate-200 bg-white focus:border-[#0E7C5B] focus:outline-none font-mono font-bold tabular-nums text-slate-900 text-center`;

  const colonCls =
    variant === 'dark'
      ? 'font-mono font-bold text-emerald-300 select-none'
      : 'font-mono font-bold text-slate-400 select-none';

  return (
    <div
      className={
        variant === 'dark'
          ? 'inline-flex items-center gap-1'
          : 'flex items-center gap-1.5 w-full'
      }
    >
      <select
        id={id}
        aria-label={`${ariaLabel} (giờ)`}
        value={hour}
        onChange={(e) => onChange(`${e.target.value}:${minute}`)}
        className={selectCls}
      >
        {HOURS.map((h) => (
          <option key={h} value={h}>
            {h}g
          </option>
        ))}
      </select>
      <span className={colonCls} aria-hidden="true">
        :
      </span>
      <select
        aria-label={`${ariaLabel} (phút)`}
        value={minute}
        onChange={(e) => onChange(`${hour}:${e.target.value}`)}
        className={selectCls}
      >
        {MINUTES.map((m) => (
          <option key={m} value={m}>
            {m}p
          </option>
        ))}
      </select>
    </div>
  );
}
