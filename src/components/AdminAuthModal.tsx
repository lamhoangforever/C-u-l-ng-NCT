import { useState, type FormEvent } from 'react';
import { Lock, ShieldCheck, X } from 'lucide-react';
import type { AuthStatus } from '../types';
import { api } from '../lib/api';

interface AdminAuthModalProps {
  open: boolean;
  authStatus: AuthStatus;
  onClose: () => void;
  onAuthenticated: (token: string) => void;
  onRefreshAuthStatus?: () => Promise<void>;
}

export function AdminAuthModal({
  open,
  authStatus,
  onClose,
  onAuthenticated,
  onRefreshAuthStatus,
}: AdminAuthModalProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const isSetup = authStatus.needsSetup;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (password.trim().length < 4) {
      setError('Mật khẩu cần tối thiểu 4 ký tự.');
      return;
    }

    if (isSetup && password !== confirmPassword) {
      setError('Mật khẩu xác nhận không khớp.');
      return;
    }

    setSubmitting(true);
    try {
      const res = isSetup
        ? await api.setupAdmin(password.trim())
        : await api.loginAdmin(password.trim());
      setPassword('');
      setConfirmPassword('');
      onAuthenticated(res.token);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể xác thực quản trị viên.';
      setError(msg);
      if (isSetup && onRefreshAuthStatus && msg.includes('đã được thiết lập')) {
        void onRefreshAuthStatus();
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-auth-title"
    >
      <div className="w-full md:max-w-md bg-white rounded-t-3xl md:rounded-2xl p-6 pb-8 md:pb-6 shadow-xl">
        <div className="w-10 h-1.5 bg-slate-200 rounded-full mx-auto mb-4 md:hidden" />

        <div className="flex items-start justify-between gap-4 mb-4">
          <div>
            <h2 id="admin-auth-title" className="text-lg font-bold text-slate-900">
              {isSetup ? 'Thiết lập mật khẩu Quản trị viên' : 'Đăng nhập Quản trị viên'}
            </h2>
            <p className="text-sm text-slate-500 mt-1">
              {isSetup
                ? 'Tạo mật khẩu cho ban tổ chức để bấm bốc thăm VĐV, điều chỉnh giờ thi đấu và cập nhật tỉ số. Thành viên khác chỉ cần mở xem trực tiếp.'
                : authStatus.envConfigured
                  ? 'Nhập mật khẩu quản trị viên đã cấu hình trong biến môi trường ADMIN_PASSCODE để điều hành giải đấu.'
                  : 'Chỉ quản trị viên mới có quyền bấm bốc thăm, điều chỉnh thời gian thi đấu và cập nhật kết quả trận đấu.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="min-w-[44px] min-h-[44px] -mt-2 -mr-2 flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-xl"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="admin-password"
              className="block text-sm font-medium text-slate-700 mb-1.5"
            >
              {isSetup ? 'Mật khẩu quản trị mới' : 'Mật khẩu quản trị'}
            </label>
            <input
              id="admin-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Nhập tối thiểu 4 ký tự"
              autoFocus
              required
              className="w-full h-12 px-4 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#0E7C5B] focus:outline-none focus:ring-2 focus:ring-[#0E7C5B]/20 text-base text-slate-900"
            />
          </div>

          {isSetup && (
            <div>
              <label
                htmlFor="admin-password-confirm"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Nhập lại mật khẩu
              </label>
              <input
                id="admin-password-confirm"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Xác nhận mật khẩu"
                required
                className="w-full h-12 px-4 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#0E7C5B] focus:outline-none focus:ring-2 focus:ring-[#0E7C5B]/20 text-base text-slate-900"
              />
            </div>
          )}

          {error && (
            <p className="text-sm font-medium text-red-700 bg-red-50 px-3.5 py-2.5 rounded-xl">
              {error}
            </p>
          )}

          <div className="flex gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 h-12 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              Chỉ xem giải
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 h-12 rounded-xl bg-[#0E7C5B] hover:bg-[#0B664A] disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              {isSetup ? <ShieldCheck className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
              <span>{submitting ? 'Đang xác thực...' : isSetup ? 'Lưu & Kích hoạt' : 'Đăng nhập'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
