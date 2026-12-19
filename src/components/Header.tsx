import { Activity, Bell, LayoutGrid, Lock, LogOut, ShieldCheck, Trophy, Users } from 'lucide-react';

export type NavTab = 'matches' | 'groups' | 'athletes' | 'motion_scorer' | 'notifications';

interface HeaderProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  isAdmin: boolean;
  unreadCount: number;
  onOpenAdminModal: () => void;
  onLogout: () => void;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; mobileLabel: string; icon: typeof Trophy }> = [
  { id: 'matches', label: 'Trận đấu', mobileLabel: 'Trận đấu', icon: Trophy },
  { id: 'groups', label: 'Bảng đấu', mobileLabel: 'Bảng đấu', icon: LayoutGrid },
  { id: 'athletes', label: 'Vận động viên', mobileLabel: 'VĐV', icon: Users },
  { id: 'motion_scorer', label: 'Tính điểm', mobileLabel: 'Tính điểm', icon: Activity },
  { id: 'notifications', label: 'Thông báo', mobileLabel: 'Thông báo', icon: Bell },
];

export function Header({
  activeTab,
  onSelectTab,
  isAdmin,
  unreadCount,
  onOpenAdminModal,
  onLogout,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
      <div className="max-w-6xl mx-auto h-12 md:h-16 px-3.5 md:px-6 flex items-center justify-between gap-2 md:gap-8">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => onSelectTab('matches')}
          className="min-w-0 text-[15px] md:text-lg font-extrabold tracking-tight text-slate-900 flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E7C5B] rounded-md"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="text-[#0E7C5B] shrink-0"
          >
            <path
              d="M6.5 3.5L11.5 13.5M17.5 3.5L12.5 13.5M12 2.5V13.5M7.5 8.5H16.5"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
            <path
              d="M9 14.5C9 17.5 10.2 20 12 20C13.8 20 15 17.5 15 14.5H9Z"
              fill="currentColor"
            />
          </svg>
          <span className="truncate">Hội cầu lông Nguyễn Công Trứ</span>
        </button>

        {/* Zone 2: Clean single-line desktop nav links */}
        <nav aria-label="Điều hướng chính" className="hidden md:flex items-center gap-7">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative py-2 text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E7C5B] rounded-sm ${
                  active ? 'text-[#0E7C5B]' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>{item.label}</span>
                {item.id === 'notifications' && unreadCount > 0 && (
                  <span className="ml-1.5 font-mono text-xs tabular-nums text-amber-700 font-semibold">
                    ({unreadCount})
                  </span>
                )}
                {active && (
                  <span className="absolute left-0 right-0 -bottom-[17px] h-0.5 bg-[#0E7C5B]" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="shrink-0 flex items-center">
          {isAdmin ? (
            <button
              type="button"
              onClick={onLogout}
              className="min-h-[36px] md:min-h-[40px] px-2.5 md:px-4 py-1.5 text-xs md:text-sm font-semibold text-[#0E7C5B] bg-emerald-50 hover:bg-emerald-100 rounded-xl transition-colors duration-150 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              title="Đăng xuất quyền quản trị viên"
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Admin</span>
              <LogOut className="w-3.5 h-3.5 ml-0.5 text-emerald-700/70 shrink-0" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAdminModal}
              className="min-h-[36px] md:min-h-[40px] px-2.5 md:px-4 py-1.5 text-xs md:text-sm font-semibold text-white bg-[#0E7C5B] hover:bg-[#0B664A] rounded-xl transition-colors duration-150 flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>Quản trị</span>
            </button>
          )}
        </div>
      </div>

      {/* Mobile sticky top navigation bar (placed at top to avoid overlapping bottom-right Netlify badge) */}
      <nav
        aria-label="Thanh điều hướng di động"
        className="md:hidden border-t border-slate-100 bg-white/95"
      >
        <div className="grid grid-cols-5 h-[52px]">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors duration-150 focus-visible:outline-none ${
                  active
                    ? 'text-[#0E7C5B] bg-emerald-50/50'
                    : 'text-slate-500 active:text-slate-800'
                }`}
              >
                <div className="relative">
                  <Icon className="w-[18px] h-[18px]" strokeWidth={active ? 2.3 : 1.8} />
                  {item.id === 'notifications' && unreadCount > 0 && (
                    <span className="absolute -top-1 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-600 text-white text-[10px] font-mono font-bold flex items-center justify-center tabular-nums">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                </div>
                <span
                  className={`text-[11px] leading-tight tracking-tight whitespace-nowrap ${
                    active ? 'font-bold' : 'font-medium'
                  }`}
                >
                  {item.mobileLabel}
                </span>
                {active && (
                  <span className="absolute bottom-0 left-3 right-3 h-0.5 rounded-full bg-[#0E7C5B]" />
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </header>
  );
}
