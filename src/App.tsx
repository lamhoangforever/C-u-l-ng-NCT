import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Bell,
  CalendarClock,
  FolderPlus,
  Loader2,
  RefreshCw,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import type {
  Athlete,
  AudioAnnouncementSettings,
  AuthStatus,
  BestOfSets,
  Category,
  CategoryDrawConfig,
  Match,
  MatchStatus,
  NotificationItem,
  Pair,
  PairingMode,
  SetScore,
  SkillTier,
  TournamentState,
  TournamentSummary,
} from './types';
import { api, ApiError } from './lib/api';
import {
  createDefaultCategoryDrawConfig,
  DEFAULT_FINAL_FORMAT,
  DEFAULT_QUALIFYING_FORMAT,
  formatDateShortVi,
  normalizeClientTournamentState,
  TIER_ORDER,
} from './lib/tournamentEngine';
import {
  buildBulkDrawSpeech,
  buildCourtCallSpeech,
  buildMatchResultSpeech,
  buildPairDrawSpeech,
  resolveNotificationSpeechText,
} from './lib/announcements';
import {
  courtAnnouncer,
  playCourtChime,
  sendBrowserNotification,
  unlockCourtAudio,
  type AnnouncerSnapshot,
} from './lib/sound';
import { Header, type NavTab } from './components/Header';
import { MatchesView } from './components/MatchesView';
import { GroupsView } from './components/GroupsView';
import { AthletesView } from './components/AthletesView';
import { NotificationsView } from './components/NotificationsView';
import { ScoreDrawer } from './components/ScoreDrawer';
import { ScheduleDrawer } from './components/ScheduleDrawer';
import { AdminAuthModal } from './components/AdminAuthModal';
import { AthleteDrawModal } from './components/AthleteDrawModal';
import { AthleteFormModal } from './components/AthleteFormModal';
import { TournamentPosterModal } from './components/TournamentPosterModal';
import {
  TournamentManagerModal,
  type CreateTournamentPayload,
} from './components/TournamentManagerModal';
import { TimeSelect } from './components/TimeSelect';
import { MotionScoreboardView } from './components/MotionScoreboardView';
import type { PosterScope } from './lib/posterRenderer';

export default function App() {
  const [state, setState] = useState<TournamentState | null>(null);
  const [tournaments, setTournaments] = useState<TournamentSummary[]>([]);
  const [activeTournamentId, setActiveTournamentId] = useState('');
  const [viewingState, setViewingState] = useState<TournamentState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Navigation & UI state
  const [activeTab, setActiveTab] = useState<NavTab>('matches');
  const [motionMatchId, setMotionMatchId] = useState<string | null>(null);
  const [spotlightPlayer, setSpotlightPlayer] = useState('');
  const [scoringMatch, setScoringMatch] = useState<Match | null>(null);
  const [schedulingMatch, setSchedulingMatch] = useState<Match | null>(null);
  const [drawTarget, setDrawTarget] = useState<{
    athleteId: string;
    category?: Category;
  } | null>(null);
  const [posterModal, setPosterModal] = useState<{
    open: boolean;
    scope: PosterScope;
  }>({ open: false, scope: 'MD' });
  const [tournamentModal, setTournamentModal] = useState<{
    open: boolean;
    view: 'list' | 'create';
  }>({ open: false, view: 'list' });
  const [athleteFormModal, setAthleteFormModal] = useState<{
    open: boolean;
    editing: Athlete | null;
  }>({ open: false, editing: null });
  const [arrangingSchedule, setArrangingSchedule] = useState(false);
  const [syncingNow, setSyncingNow] = useState(false);

  // Admin token held strictly in React state memory (never localStorage / sessionStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus>({
    authenticated: false,
    needsSetup: false,
    envConfigured: false,
  });
  const [adminModalOpen, setAdminModalOpen] = useState(false);

  // Real-time notifications & Stadium PA voice announcements
  const [audioSettings, setAudioSettings] = useState<AudioAnnouncementSettings>({
    enabled: false,
    voiceName: 'Kore',
    announceDraw: true,
    announceResults: true,
    announceCourtCalls: true,
  });
  const [announcerSnap, setAnnouncerSnap] = useState<AnnouncerSnapshot>(() =>
    courtAnnouncer.getSnapshot()
  );
  const [unreadCount, setUnreadCount] = useState(0);
  const [liveBanner, setLiveBanner] = useState<NotificationItem | null>(null);

  const audioSettingsRef = useRef(audioSettings);
  const activeTabRef = useRef(activeTab);
  const lastSyncedUpdatedAtRef = useRef('');
  const lastSyncedTournamentIdRef = useRef('');
  const lastSyncVersionRef = useRef('');
  const lastNotifIdRef = useRef<string | null>(null);
  const syncInFlightRef = useRef(false);
  const stateVersionRef = useRef(0);
  audioSettingsRef.current = audioSettings;
  activeTabRef.current = activeTab;

  useEffect(() => courtAnnouncer.subscribe(setAnnouncerSnap), []);

  const handleIncomingNotification = useCallback((notif: NotificationItem) => {
    if (!notif || !notif.id || notif.id === lastNotifIdRef.current) return;
    lastNotifIdRef.current = notif.id;
    setLiveBanner(notif);
    if (activeTabRef.current !== 'notifications') {
      setUnreadCount((c) => c + 1);
    }
    const cfg = audioSettingsRef.current;
    if (cfg.enabled) {
      const allowed =
        (notif.type === 'draw_complete' && cfg.announceDraw) ||
        (notif.type === 'match_finished' && cfg.announceResults) ||
        ((notif.type === 'court_call' || notif.type === 'next_match') &&
          cfg.announceCourtCalls);
      if (allowed) {
        courtAnnouncer.enqueue({
          id: notif.id,
          title: notif.title,
          text: resolveNotificationSpeechText(notif),
          type: notif.type,
          voiceName: cfg.voiceName,
          notificationId: notif.id,
        });
      } else {
        void playCourtChime(notif.type);
      }
      sendBrowserNotification(notif.title, notif.message);
    }
  }, []);

  const applyStateUpdate = useCallback((raw: unknown): TournamentState | null => {
    const normalized = normalizeClientTournamentState(raw);
    if (!normalized) return null;
    stateVersionRef.current += 1;
    lastSyncedUpdatedAtRef.current = normalized.updatedAt;
    lastSyncedTournamentIdRef.current = normalized.id;
    if (lastNotifIdRef.current === null && normalized.notifications[0]?.id) {
      lastNotifIdRef.current = normalized.notifications[0].id;
    }
    setState(normalized);
    return normalized;
  }, []);

  const applyViewingStateUpdate = useCallback((raw: unknown): TournamentState | null => {
    const normalized = normalizeClientTournamentState(raw);
    if (!normalized) return null;
    setViewingState(normalized);
    return normalized;
  }, []);

  const syncFromServer = useCallback(
    async (force = false) => {
      if (syncInFlightRef.current) return;
      syncInFlightRef.current = true;
      const startVersion = stateVersionRef.current;
      if (force) setSyncingNow(true);
      try {
        const meta = await api.getSync();
        if (!force && stateVersionRef.current !== startVersion) {
          return;
        }
        const versionChanged =
          Boolean(meta.syncVersion) &&
          Boolean(lastSyncVersionRef.current) &&
          meta.syncVersion !== lastSyncVersionRef.current;
        const hasRemoteChange =
          force ||
          versionChanged ||
          meta.updatedAt !== lastSyncedUpdatedAtRef.current ||
          meta.activeTournamentId !== lastSyncedTournamentIdRef.current;

        if (hasRemoteChange) {
          const prevNotifId = lastNotifIdRef.current;
          const [freshState, freshTournaments] = await Promise.all([
            api.getState(),
            api.getTournaments(),
          ]);
          // Avoid clobbering a newer local Admin mutation that finished while this poll was in flight
          if (!force && stateVersionRef.current !== startVersion) {
            return;
          }
          const normalized = applyStateUpdate(freshState);
          if (normalized) {
            if (meta.syncVersion) {
              lastSyncVersionRef.current = meta.syncVersion;
            }
            setActiveTournamentId(freshTournaments.activeTournamentId || normalized.id);
            setViewingState((prev) => (prev && prev.id === normalized.id ? null : prev));
            const newest = normalized.notifications[0];
            if (newest && newest.id && newest.id !== prevNotifId && prevNotifId !== null) {
              handleIncomingNotification(newest);
            }
          }
          if (Array.isArray(freshTournaments.tournaments)) {
            setTournaments(freshTournaments.tournaments);
          }
        } else if (meta.syncVersion && !lastSyncVersionRef.current) {
          lastSyncVersionRef.current = meta.syncVersion;
        }

        if (force) {
          setLiveBanner({
            id: `sync_ok_${Date.now()}`,
            type: 'draw_complete',
            title: 'Đã đồng bộ dữ liệu mới nhất',
            message: 'Dữ liệu bảng đấu, tỉ số và danh sách VĐV đã được cập nhật từ máy chủ.',
            createdAt: new Date().toISOString(),
          });
        }
      } catch (err) {
        if (force) {
          setLiveBanner({
            id: `sync_err_${Date.now()}`,
            type: 'court_call',
            title: 'Không thể đồng bộ dữ liệu',
            message:
              err instanceof Error ? err.message : 'Vui lòng kiểm tra kết nối mạng và thử lại.',
            createdAt: new Date().toISOString(),
          });
        }
      } finally {
        syncInFlightRef.current = false;
        if (force) setSyncingNow(false);
      }
    },
    [applyStateUpdate, handleIncomingNotification]
  );

  const isAdmin = Boolean(adminToken && authStatus.authenticated);
  const displayedState = viewingState ?? state;
  const isViewingArchive = Boolean(viewingState && state && viewingState.id !== state.id);
  const effectiveIsAdmin = isAdmin && !isViewingArchive;
  const activeQualifyingFormat = state?.qualifyingFormat ?? DEFAULT_QUALIFYING_FORMAT;
  const activeFinalFormat = state?.finalFormat ?? DEFAULT_FINAL_FORMAT;
  const activeDrawAthlete =
    drawTarget && displayedState
      ? displayedState.athletes.find((a) => a.id === drawTarget.athleteId) ?? null
      : null;

  const refreshAuthStatus = useCallback(async (token: string | null) => {
    try {
      const status = await api.getAuthStatus(token);
      setAuthStatus(status);
      if (!status.authenticated && token) {
        setAdminToken(null);
      }
    } catch {
      // Keep previous auth status on transient network errors
    }
  }, []);

  useEffect(() => {
    let active = true;
    let es: EventSource | null = null;
    let pollTimer: number | null = null;
    let currentPollMs = 0;

    const startSyncPolling = (intervalMs: number) => {
      if (!active) return;
      if (pollTimer !== null && currentPollMs <= intervalMs) return;
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
      }
      currentPollMs = intervalMs;
      pollTimer = window.setInterval(() => {
        if (!document.hidden) {
          void syncFromServer(false);
        }
      }, intervalMs);
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void syncFromServer(false);
      }
    };

    const handleOnlineOrPageShow = () => {
      void syncFromServer(false);
    };

    async function init() {
      try {
        const [initialState, tournamentsRes, status, syncMeta] = await Promise.all([
          api.getState(),
          api.getTournaments(),
          api.getAuthStatus(null),
          api.getSync().catch(() => null),
        ]);
        if (!active) return;
        const normalizedInitial = applyStateUpdate(initialState);
        if (!normalizedInitial) {
          throw new Error('Dữ liệu giải đấu không hợp lệ. Vui lòng tải lại trang.');
        }
        if (syncMeta?.syncVersion) {
          lastSyncVersionRef.current = syncMeta.syncVersion;
        }
        setTournaments(Array.isArray(tournamentsRes.tournaments) ? tournamentsRes.tournaments : []);
        setActiveTournamentId(tournamentsRes.activeTournamentId || normalizedInitial.id);
        setAuthStatus(status);
        setLoadError(null);

        window.addEventListener('focus', handleVisibilityOrFocus);
        window.addEventListener('online', handleOnlineOrPageShow);
        window.addEventListener('pageshow', handleOnlineOrPageShow);
        document.addEventListener('visibilitychange', handleVisibilityOrFocus);

        // Use SSE on live single-instance Node server + safety-net polling,
        // and fast 4s /api/sync polling on Netlify Functions / shared cloud store
        const useSse =
          syncMeta?.storageMode !== 'netlify-blobs' && typeof EventSource !== 'undefined';

        if (useSse) {
          // Keep a gentle 10s safety-net poll even while SSE is active in case a proxy stalls SSE
          startSyncPolling(10_000);
          es = new EventSource('/api/events');
          es.addEventListener('state', (evt) => {
            try {
              const parsed = JSON.parse((evt as MessageEvent).data) as unknown;
              const nextState = applyStateUpdate(parsed);
              if (!nextState) return;
              setActiveTournamentId(nextState.id);
              setViewingState((prev) => (prev && prev.id === nextState.id ? null : prev));
            } catch {
              // Ignore malformed frame
            }
          });

          es.addEventListener('tournaments', (evt) => {
            try {
              const payload = JSON.parse((evt as MessageEvent).data) as {
                activeTournamentId: string;
                tournaments: TournamentSummary[];
              };
              if (Array.isArray(payload.tournaments)) {
                setTournaments(payload.tournaments);
              }
              if (payload.activeTournamentId) {
                setActiveTournamentId(payload.activeTournamentId);
              }
            } catch {
              // Ignore malformed frame
            }
          });

          es.addEventListener('notification', (evt) => {
            try {
              const notif = JSON.parse((evt as MessageEvent).data) as NotificationItem;
              handleIncomingNotification(notif);
            } catch {
              // Ignore malformed notification
            }
          });

          es.onerror = () => {
            // Seamlessly switch to fast /api/sync polling if SSE stream cannot stay open
            startSyncPolling(4_000);
          };
        } else {
          startSyncPolling(4_000);
        }
      } catch (err) {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Không thể kết nối máy chủ giải đấu.');
      } finally {
        if (active) setLoading(false);
      }
    }
    init();

    return () => {
      active = false;
      es?.close();
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
      }
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('online', handleOnlineOrPageShow);
      window.removeEventListener('pageshow', handleOnlineOrPageShow);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [applyStateUpdate, handleIncomingNotification, syncFromServer]);

  useEffect(() => {
    if (!liveBanner) return;
    const t = setTimeout(() => setLiveBanner(null), 7000);
    return () => clearTimeout(t);
  }, [liveBanner]);

  function handleSelectTab(tab: NavTab) {
    setActiveTab(tab);
    if (tab === 'notifications') {
      setUnreadCount(0);
    }
  }

  function handleOpenMotionScorerForMatch(match: Match) {
    setMotionMatchId(match.id);
    setActiveTab('motion_scorer');
  }

  async function openAdminModal() {
    await refreshAuthStatus(adminToken);
    setAdminModalOpen(true);
  }

  async function handleAuthenticated(token: string) {
    setAdminToken(token);
    setAuthStatus((prev) => ({ ...prev, authenticated: true, needsSetup: false }));
    await refreshAuthStatus(token);
  }

  async function handleLogout() {
    try {
      await api.logout(adminToken);
    } catch {
      // Ignore logout network error
    }
    setAdminToken(null);
    setScoringMatch(null);
    setSchedulingMatch(null);
    await refreshAuthStatus(null);
  }

  async function handleUpdateAudioSettings(patch: Partial<AudioAnnouncementSettings>) {
    const wasEnabled = audioSettings.enabled;
    const next = { ...audioSettings, ...patch };
    setAudioSettings(next);

    if (patch.enabled === true && !wasEnabled) {
      unlockCourtAudio();
      void playCourtChime('court_call');
      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'default'
      ) {
        try {
          await Notification.requestPermission();
        } catch {
          // Permission denied or unsupported
        }
      }
    } else if (patch.enabled === false) {
      courtAnnouncer.stop();
    }
  }

  function handleTestSpeaker() {
    courtAnnouncer.speakNow({
      id: 'test_pa_speaker',
      title: 'Kiểm tra loa sân đấu',
      text: `Xin chào các vận động viên tham dự ${state?.tournamentName ?? 'Giải Cầu Lông Nội Bộ'}. Hệ thống loa thông báo kết quả bốc thăm, tỉ số trận đấu và gọi sân đã sẵn sàng hoạt động.`,
      type: 'court_call',
      voiceName: audioSettings.voiceName,
    });
  }

  function handleStopSpeaker() {
    courtAnnouncer.stop();
  }

  function handleSpeakNotification(notif: NotificationItem) {
    if (announcerSnap.speakingId === notif.id || announcerSnap.loadingId === notif.id) {
      courtAnnouncer.stop();
      return;
    }
    courtAnnouncer.speakNow({
      id: notif.id,
      title: notif.title,
      text: resolveNotificationSpeechText(notif),
      type: notif.type,
      voiceName: audioSettings.voiceName,
      notificationId: notif.id,
    });
  }

  function handleSpeakMatch(match: Match) {
    const jobId = `match_${match.id}`;
    if (announcerSnap.speakingId === jobId || announcerSnap.loadingId === jobId) {
      courtAnnouncer.stop();
      return;
    }
    const isCompleted = match.status === 'completed';
    const datePrefix = match.scheduledDate ? `${formatDateShortVi(match.scheduledDate)} ` : '';
    courtAnnouncer.speakNow({
      id: jobId,
      title: isCompleted
        ? `Kết quả · Sân ${match.court}`
        : `Gọi sân · Sân ${match.court} (${datePrefix}${match.scheduledTime})`,
      text: isCompleted
        ? buildMatchResultSpeech(match)
        : buildCourtCallSpeech(match),
      type: isCompleted ? 'match_finished' : 'court_call',
      voiceName: audioSettings.voiceName,
    });
  }

  function handleSpeakDrawPair(pair: Pair) {
    const jobId = `pair_${pair.id}`;
    if (announcerSnap.speakingId === jobId || announcerSnap.loadingId === jobId) {
      courtAnnouncer.stop();
      return;
    }
    courtAnnouncer.speakNow({
      id: jobId,
      title: `Kết quả bốc thăm · Bảng ${pair.groupId}`,
      text: buildPairDrawSpeech(pair),
      type: 'draw_complete',
      voiceName: audioSettings.voiceName,
    });
  }

  function handleSpeakCategoryDraw(category: Category, pairs: Pair[]) {
    const jobId = `draw_${category}`;
    if (announcerSnap.speakingId === jobId || announcerSnap.loadingId === jobId) {
      courtAnnouncer.stop();
      return;
    }
    courtAnnouncer.speakNow({
      id: jobId,
      title: `Kết quả bốc thăm`,
      text: buildBulkDrawSpeech(category, pairs),
      type: 'draw_complete',
      voiceName: audioSettings.voiceName,
    });
  }

  // Admin mutation wrappers
  async function handleDrawForAthlete(
    category: Category,
    athleteId: string,
    allowedPartnerTiers?: SkillTier[],
    preferredGroupCount?: number
  ) {
    const effectiveGroupCount =
      preferredGroupCount ?? state?.categoryDrawConfig?.[category]?.groupCount;
    const res = await api.drawForAthlete(
      category,
      athleteId,
      adminToken,
      allowedPartnerTiers,
      effectiveGroupCount
    );
    applyStateUpdate(res.state);
    return {
      newPair: res.newPair,
      createdMatches: res.createdMatches,
    };
  }

  async function handleSaveScore(
    matchId: string,
    payload: {
      sets: SetScore[];
      court: number;
      status: MatchStatus;
      bestOf?: BestOfSets | null;
      pointsPerSet?: number | null;
    }
  ) {
    const res = await api.updateMatchScore(matchId, payload, adminToken);
    applyStateUpdate(res.state);
  }

  async function handleSaveSchedule(
    matchId: string,
    payload: { scheduledDate: string; scheduledTime: string; court: number }
  ) {
    const res = await api.updateMatchSchedule(matchId, payload, adminToken);
    applyStateUpdate(res.state);
  }

  function reportMutationError(actionLabel: string, err: unknown) {
    if (err instanceof ApiError && err.status === 401) {
      setAdminToken(null);
      setAuthStatus((prev) => ({ ...prev, authenticated: false }));
      void refreshAuthStatus(null);
      setAdminModalOpen(true);
      setLiveBanner({
        id: `auth_err_${Date.now()}`,
        type: 'court_call',
        title: 'Phiên quản trị đã hết hạn',
        message: 'Vui lòng đăng nhập lại quyền quản trị viên để lưu và đồng bộ thay đổi.',
        createdAt: new Date().toISOString(),
      });
      return;
    }
    setLiveBanner({
      id: `save_err_${Date.now()}`,
      type: 'court_call',
      title: `Không thể ${actionLabel}`,
      message:
        err instanceof Error
          ? err.message
          : 'Không thể lưu thay đổi lên máy chủ. Vui lòng thử lại.',
      createdAt: new Date().toISOString(),
    });
  }

  async function handleAutoArrangeSchedule() {
    if (!isAdmin || !state) return;
    setArrangingSchedule(true);
    try {
      const next = await api.autoArrangeSchedule(
        {
          startDate: state.startDate,
          startTime: state.startTime,
          matchDurationMinutes: state.matchDurationMinutes,
          courtsCount: state.courtsCount,
        },
        adminToken
      );
      applyStateUpdate(next);
    } catch (err) {
      reportMutationError('xếp lại giờ đấu', err);
    } finally {
      setArrangingSchedule(false);
    }
  }

  async function handleCallCourt(match: Match) {
    try {
      const res = await api.callCourt(match.id, adminToken);
      applyStateUpdate(res.state);
    } catch (err) {
      reportMutationError('gọi sân thi đấu', err);
    }
  }

  async function handleGenerateDraw(
    category: Category,
    groupCount: number,
    pairingMode: PairingMode,
    shuffleWithinBand: boolean,
    allowedTiers?: SkillTier[]
  ) {
    const res = await api.generateDraw(
      category,
      { groupCount, pairingMode, shuffleWithinBand, allowedTiers },
      adminToken
    );
    applyStateUpdate(res.state);
    return {
      drawnPairs: res.drawnPairs,
      balanceSummary: res.balanceSummary,
      unmatchedCount: res.unmatchedCount,
    };
  }

  async function handleResetCategoryDraw(category: Category) {
    const res = await api.resetCategoryDraw(category, adminToken);
    applyStateUpdate(res.state);
  }

  async function handleGenerateKnockout(category: Category) {
    const res = await api.generateKnockout(category, adminToken);
    applyStateUpdate(res.state);
  }

  async function handleAddAthlete(payload: Omit<Athlete, 'id'>) {
    const res = await api.addAthlete(payload, adminToken);
    applyStateUpdate(res.state);
  }

  async function handleImportAthletes(payload: {
    athletes: Array<Omit<Athlete, 'id'>>;
    mode: 'append' | 'replace';
  }) {
    const res = await api.importAthletes(payload, adminToken);
    applyStateUpdate(res.state);
    return {
      addedCount: res.addedCount,
      updatedCount: res.updatedCount,
      totalCount: res.totalCount,
    };
  }

  async function handleUpdateAthlete(id: string, payload: Omit<Athlete, 'id'>) {
    const res = await api.updateAthlete(id, payload, adminToken);
    applyStateUpdate(res.state);
  }

  async function handleDeleteAthlete(id: string) {
    const res = await api.deleteAthlete(id, adminToken);
    applyStateUpdate(res.state);
  }

  async function handleAddPair(payload: {
    category: Category;
    player1Id: string;
    player2Id: string;
    groupId: string;
  }) {
    const res = await api.addPair(payload, adminToken);
    applyStateUpdate(res.state);
  }

  async function handleUpdatePair(
    pairId: string,
    payload: { player1Id: string; player2Id: string; groupId: string }
  ) {
    const res = await api.updatePair(pairId, payload, adminToken);
    applyStateUpdate(res.state);
  }

  async function handleDeletePair(pairId: string) {
    const res = await api.deletePair(pairId, adminToken);
    applyStateUpdate(res.state);
  }

  async function handleRebalanceGroups(category: Category, groupCount: number) {
    const res = await api.rebalanceCategoryGroups(category, groupCount, adminToken);
    applyStateUpdate(res.state);
    return res.groupSummaries;
  }

  async function handleSettingsChange(
    patch: Partial<
      Pick<
        TournamentState,
        | 'courtsCount'
        | 'bestOf'
        | 'qualifyingFormat'
        | 'finalFormat'
        | 'categoryDrawConfig'
        | 'startDate'
        | 'startTime'
        | 'matchDurationMinutes'
      >
    >
  ) {
    if (!isAdmin) return;
    try {
      const next = await api.updateSettings(patch, adminToken);
      applyStateUpdate(next);
    } catch (err) {
      reportMutationError('lưu cài đặt giải đấu', err);
    }
  }

  async function handleUpdateCategoryDrawConfig(
    category: Category,
    patch: Partial<CategoryDrawConfig>
  ) {
    if (!isAdmin || !state) return;
    const base = state.categoryDrawConfig ?? createDefaultCategoryDrawConfig();
    const nextConfig: Record<Category, CategoryDrawConfig> = {
      ...base,
      [category]: {
        ...base[category],
        ...patch,
      },
    };
    await handleSettingsChange({ categoryDrawConfig: nextConfig });
  }

  async function handleUpdateCategoryPartnerTiers(
    category: Category,
    sourceTier: SkillTier,
    partnerTiers: SkillTier[]
  ) {
    if (!isAdmin || !state) return;
    const base = state.categoryDrawConfig ?? createDefaultCategoryDrawConfig();
    const prevMap = base[category].tierPartnerMap;
    const nextMap: Record<SkillTier, SkillTier[]> = {
      ...prevMap,
      [sourceTier]: partnerTiers,
    };

    // Keep symmetric links in sync when updating a single tier from the modal
    for (const other of TIER_ORDER) {
      if (other === sourceTier) continue;
      const otherList = prevMap[other] ?? [];
      const shouldLink = partnerTiers.includes(other);
      const currentlyLinked = otherList.includes(sourceTier);
      if (shouldLink && !currentlyLinked) {
        nextMap[other] = TIER_ORDER.filter((t) => t === sourceTier || otherList.includes(t));
      } else if (!shouldLink && currentlyLinked && otherList.length > 1) {
        nextMap[other] = otherList.filter((t) => t !== sourceTier);
      }
    }

    await handleUpdateCategoryDrawConfig(category, { tierPartnerMap: nextMap });
  }

  // Multi-tournament lifecycle & archive handlers
  async function handleViewTournament(id: string) {
    setDrawTarget(null);
    setScoringMatch(null);
    setSchedulingMatch(null);
    if (state && id === state.id) {
      setViewingState(null);
      return;
    }
    const res = await api.getTournamentById(id);
    applyViewingStateUpdate(res.state);
  }

  async function handleFetchTournamentState(id: string): Promise<TournamentState> {
    if (state && id === state.id) return state;
    if (viewingState && id === viewingState.id) return viewingState;
    const res = await api.getTournamentById(id);
    const normalized = normalizeClientTournamentState(res.state);
    if (!normalized) {
      throw new Error('Không thể đọc dữ liệu giải đấu.');
    }
    return normalized;
  }

  async function handleActivateTournament(id: string) {
    const res = await api.activateTournament(id, adminToken);
    applyStateUpdate(res.state);
    setActiveTournamentId(res.activeTournamentId);
    setTournaments(res.tournaments);
    setViewingState(null);
    setDrawTarget(null);
    setScoringMatch(null);
    setSchedulingMatch(null);
  }

  async function handleCompleteTournament(id: string) {
    const res = await api.completeTournament(id, adminToken);
    applyStateUpdate(res.activeState);
    setActiveTournamentId(res.activeTournamentId);
    setTournaments(res.tournaments);
    if (viewingState && viewingState.id === id) {
      applyViewingStateUpdate(res.state);
    }
  }

  async function handleReopenTournament(id: string) {
    const res = await api.reopenTournament(id, adminToken);
    applyStateUpdate(res.activeState);
    setActiveTournamentId(res.activeTournamentId);
    setTournaments(res.tournaments);
    if (viewingState && viewingState.id === id) {
      applyViewingStateUpdate(res.state);
    }
  }

  async function handleDeleteTournament(id: string) {
    const res = await api.deleteTournament(id, adminToken);
    applyStateUpdate(res.state);
    setActiveTournamentId(res.activeTournamentId);
    setTournaments(res.tournaments);
    if (viewingState && viewingState.id === id) {
      setViewingState(null);
    }
  }

  async function handleCreateTournament(payload: CreateTournamentPayload) {
    const res = await api.createTournament(payload, adminToken);
    const created = applyStateUpdate(res.state);
    setActiveTournamentId(res.activeTournamentId);
    setTournaments(res.tournaments);
    setViewingState(null);
    setDrawTarget(null);
    setScoringMatch(null);
    setSchedulingMatch(null);
    setActiveTab('athletes');
    if (created?.notifications[0]) {
      setLiveBanner(created.notifications[0]);
    }
  }

  return (
    <div className="min-h-screen bg-[#F6F8F7] text-slate-900 flex flex-col">
      <Header
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        isAdmin={isAdmin}
        unreadCount={unreadCount}
        onOpenAdminModal={openAdminModal}
        onLogout={handleLogout}
      />

      {/* Incoming real-time court notification toast with 1-tap speaker replay */}
      {liveBanner && (
        <div className="fixed top-[108px] md:top-20 left-3 right-3 md:left-auto md:right-6 md:max-w-md z-40">
          <div className="bg-slate-900 text-white rounded-2xl p-4 shadow-xl flex items-start gap-3">
            <Bell className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-amber-300">{liveBanner.title}</p>
              <p className="text-sm leading-snug mt-0.5">{liveBanner.message}</p>
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleSpeakNotification(liveBanner)}
                  className="min-h-[32px] px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white flex items-center gap-1.5 transition-colors"
                >
                  {announcerSnap.loadingId === liveBanner.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-300" />
                  ) : announcerSnap.speakingId === liveBanner.id ? (
                    <Square className="w-3 h-3 fill-current text-amber-300" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5 text-amber-300" />
                  )}
                  <span>
                    {announcerSnap.speakingId === liveBanner.id ? 'Dừng loa' : 'Phát loa'}
                  </span>
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLiveBanner(null)}
              aria-label="Đóng thông báo"
              className="min-w-[36px] min-h-[36px] -mt-1 -mr-1 flex items-center justify-center text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main content container */}
      <main
        className={`flex-1 w-full max-w-6xl mx-auto px-3 sm:px-4 md:px-6 ${
          activeTab === 'motion_scorer'
            ? 'pt-2 pb-16 md:pt-5 md:pb-24'
            : 'pt-4 md:pt-7 pb-28 md:pb-24'
        }`}
      >
        {loading ? (
          <div className="space-y-4">
            <div className="h-32 rounded-2xl bg-white border border-slate-200/80 animate-pulse" />
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              <div className="h-44 rounded-2xl bg-white border border-slate-200/80 animate-pulse" />
              <div className="h-44 rounded-2xl bg-white border border-slate-200/80 animate-pulse" />
            </div>
          </div>
        ) : loadError || !state || !displayedState ? (
          <div className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center">
            <p className="text-base font-bold text-slate-900">Không thể tải dữ liệu giải đấu</p>
            <p className="text-sm text-slate-500 mt-1">{loadError ?? 'Vui lòng thử lại sau.'}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 min-h-[44px] px-5 rounded-xl bg-[#0E7C5B] text-white text-sm font-semibold"
            >
              Tải lại trang
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Read-only archived tournament preview banner */}
            {isViewingArchive && viewingState && (
              <div className="bg-slate-900 text-white rounded-2xl px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="flex items-start sm:items-center gap-2 min-w-0">
                  <Archive className="w-4 h-4 text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
                  <span className="leading-snug">
                    Đang xem lại giải đấu đã lưu:{' '}
                    <strong className="text-white">{viewingState.tournamentName}</strong> (chế độ chỉ xem)
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setViewingState(null)}
                    className="h-8 px-3 rounded-lg bg-white text-slate-900 hover:bg-slate-100 font-semibold flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Quay lại giải hiện tại</span>
                  </button>
                  {isAdmin && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleActivateTournament(viewingState.id)}
                        className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold whitespace-nowrap"
                      >
                        Đặt làm giải chính
                      </button>
                      <button
                        type="button"
                        onClick={() => setTournamentModal({ open: true, view: 'create' })}
                        className="h-8 px-3 rounded-lg bg-white/15 hover:bg-white/25 text-white font-semibold flex items-center gap-1 whitespace-nowrap"
                      >
                        <FolderPlus className="w-3.5 h-3.5" />
                        <span>Tạo giải mới từ DS VĐV này</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Admin tournament & schedule control bar (hidden on motion_scorer so board fits 1 phone screen) */}
            {effectiveIsAdmin && activeTab !== 'motion_scorer' && (
              <div className="bg-emerald-950 text-white rounded-2xl px-4 py-3.5 flex flex-col gap-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">
                    Quản trị viên · Điều chỉnh ngày giờ, sân, cặp đấu và lưu trữ giải
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTournamentModal({ open: true, view: 'list' })}
                      className="h-8 px-3 rounded-lg bg-emerald-900 border border-emerald-700 hover:bg-emerald-800 text-white font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
                    >
                      <Archive className="w-3.5 h-3.5 text-emerald-300" />
                      <span>Quản lý giải ({tournaments.length || 1})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTournamentModal({ open: true, view: 'create' })}
                      className="h-8 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-bold flex items-center gap-1.5 whitespace-nowrap transition-colors"
                    >
                      <FolderPlus className="w-3.5 h-3.5" />
                      <span>Tạo giải mới</span>
                    </button>
                    <button
                      type="button"
                      disabled={syncingNow}
                      onClick={() => void syncFromServer(true)}
                      className="h-8 px-3 rounded-lg bg-emerald-900 border border-emerald-700 hover:bg-emerald-800 text-emerald-100 font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 text-emerald-300 ${syncingNow ? 'animate-spin' : ''}`}
                      />
                      <span>{syncingNow ? 'Đang đồng bộ...' : 'Đồng bộ dữ liệu'}</span>
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <label className="flex items-center gap-1.5">
                    <span className="text-emerald-200">Ngày:</span>
                    <input
                      type="date"
                      value={state.startDate}
                      onChange={(e) => {
                        if (e.target.value) {
                          handleSettingsChange({ startDate: e.target.value });
                        }
                      }}
                      className="h-8 px-2 rounded-lg bg-emerald-900 border border-emerald-700 text-white font-mono text-xs focus:outline-none"
                    />
                  </label>
                  <div className="flex items-center gap-1.5">
                    <span className="text-emerald-200">Giờ:</span>
                    <TimeSelect
                      value={state.startTime}
                      onChange={(nextTime) => handleSettingsChange({ startTime: nextTime })}
                      variant="dark"
                      size="sm"
                      ariaLabel="Giờ bắt đầu giải"
                    />
                  </div>
                  <label className="flex items-center gap-1.5">
                    <span className="text-emerald-200">Mỗi trận:</span>
                    <select
                      value={state.matchDurationMinutes}
                      onChange={(e) =>
                        handleSettingsChange({ matchDurationMinutes: Number(e.target.value) })
                      }
                      className="h-8 px-2 rounded-lg bg-emerald-900 border border-emerald-700 text-white font-mono text-xs focus:outline-none"
                    >
                      {[15, 20, 25, 30, 35, 40].map((m) => (
                        <option key={m} value={m}>
                          {m} phút
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center gap-1.5">
                    <span className="text-emerald-200">Sân:</span>
                    <select
                      value={state.courtsCount}
                      onChange={(e) =>
                        handleSettingsChange({ courtsCount: Number(e.target.value) })
                      }
                      className="h-8 px-2 rounded-lg bg-emerald-900 border border-emerald-700 text-white font-mono text-xs focus:outline-none"
                    >
                      {[1, 2, 3, 4, 5, 6].map((n) => (
                        <option key={n} value={n}>
                          {n} sân
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <span className="text-emerald-200 whitespace-nowrap">Vòng loại:</span>
                    <select
                      aria-label="Số ván vòng loại"
                      value={activeQualifyingFormat.bestOf}
                      onChange={(e) =>
                        handleSettingsChange({
                          qualifyingFormat: {
                            ...activeQualifyingFormat,
                            bestOf: Number(e.target.value) as BestOfSets,
                          },
                        })
                      }
                      className="h-8 px-2 rounded-lg bg-emerald-900 border border-emerald-700 text-white font-mono text-xs focus:outline-none"
                    >
                      <option value={1}>1 ván</option>
                      <option value={3}>3 ván</option>
                      <option value={5}>5 ván</option>
                    </select>
                    <select
                      aria-label="Điểm mỗi ván vòng loại"
                      value={activeQualifyingFormat.pointsPerSet}
                      onChange={(e) =>
                        handleSettingsChange({
                          qualifyingFormat: {
                            ...activeQualifyingFormat,
                            pointsPerSet: Number(e.target.value),
                          },
                        })
                      }
                      className="h-8 px-2 rounded-lg bg-emerald-900 border border-emerald-700 text-white font-mono text-xs focus:outline-none"
                    >
                      {[11, 15, 21, 31].map((pts) => (
                        <option key={pts} value={pts}>
                          {pts}đ
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-emerald-200 whitespace-nowrap">Chung kết:</span>
                    <select
                      aria-label="Số ván chung kết"
                      value={activeFinalFormat.bestOf}
                      onChange={(e) =>
                        handleSettingsChange({
                          finalFormat: {
                            ...activeFinalFormat,
                            bestOf: Number(e.target.value) as BestOfSets,
                          },
                        })
                      }
                      className="h-8 px-2 rounded-lg bg-emerald-900 border border-emerald-700 text-white font-mono text-xs focus:outline-none"
                    >
                      <option value={1}>1 ván</option>
                      <option value={3}>3 ván</option>
                      <option value={5}>5 ván</option>
                    </select>
                    <select
                      aria-label="Điểm mỗi ván chung kết"
                      value={activeFinalFormat.pointsPerSet}
                      onChange={(e) =>
                        handleSettingsChange({
                          finalFormat: {
                            ...activeFinalFormat,
                            pointsPerSet: Number(e.target.value),
                          },
                        })
                      }
                      className="h-8 px-2 rounded-lg bg-emerald-900 border border-emerald-700 text-white font-mono text-xs focus:outline-none"
                    >
                      {[11, 15, 21, 31].map((pts) => (
                        <option key={pts} value={pts}>
                          {pts}đ
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    disabled={arrangingSchedule}
                    onClick={handleAutoArrangeSchedule}
                    className="h-8 px-3 rounded-lg bg-white text-emerald-950 hover:bg-emerald-50 font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
                  >
                    <CalendarClock className="w-3.5 h-3.5" />
                    <span>{arrangingSchedule ? 'Đang xếp...' : 'Xếp lại giờ đấu'}</span>
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'matches' && (
              <MatchesView
                state={displayedState}
                isAdmin={effectiveIsAdmin}
                isViewingArchive={isViewingArchive}
                tournamentsCount={tournaments.length || 1}
                audioEnabled={audioSettings.enabled}
                speakingId={announcerSnap.speakingId}
                loadingSpeechId={announcerSnap.loadingId}
                spotlightPlayer={spotlightPlayer}
                onToggleAudio={() =>
                  handleUpdateAudioSettings({ enabled: !audioSettings.enabled })
                }
                onSpeakMatch={handleSpeakMatch}
                onChangeSpotlight={setSpotlightPlayer}
                onEditScore={(m) => setScoringMatch(m)}
                onEditSchedule={(m) => setSchedulingMatch(m)}
                onCallCourt={handleCallCourt}
                onOpenPoster={(scope) => setPosterModal({ open: true, scope })}
                onOpenTournamentManager={(view) => setTournamentModal({ open: true, view })}
                onOpenAdminLogin={openAdminModal}
                onOpenMotionScorer={handleOpenMotionScorerForMatch}
              />
            )}

            {activeTab === 'groups' && (
              <GroupsView
                state={displayedState}
                isAdmin={effectiveIsAdmin}
                speakingId={announcerSnap.speakingId}
                loadingSpeechId={announcerSnap.loadingId}
                onSelectAthleteForDraw={(athlete, category) =>
                  setDrawTarget({ athleteId: athlete.id, category })
                }
                onGenerateDraw={handleGenerateDraw}
                onResetCategoryDraw={handleResetCategoryDraw}
                onRebalanceGroups={handleRebalanceGroups}
                onGenerateKnockout={handleGenerateKnockout}
                onSpeakCategoryDraw={handleSpeakCategoryDraw}
                onSpeakMatch={handleSpeakMatch}
                onEditScore={(m) => setScoringMatch(m)}
                onEditSchedule={(m) => setSchedulingMatch(m)}
                onAddPair={handleAddPair}
                onUpdatePair={handleUpdatePair}
                onDeletePair={handleDeletePair}
                onUpdateCategoryDrawConfig={handleUpdateCategoryDrawConfig}
                onOpenPoster={(scope) => setPosterModal({ open: true, scope })}
                onOpenMotionScorer={handleOpenMotionScorerForMatch}
              />
            )}

            {activeTab === 'athletes' && (
              <AthletesView
                state={displayedState}
                isAdmin={effectiveIsAdmin}
                onSelectAthleteForDraw={(athlete) =>
                  setDrawTarget({ athleteId: athlete.id })
                }
                onOpenAddAthlete={() => setAthleteFormModal({ open: true, editing: null })}
                onImportAthletes={handleImportAthletes}
              />
            )}

            {activeTab === 'motion_scorer' && (
              <MotionScoreboardView
                state={displayedState}
                isAdmin={effectiveIsAdmin}
                initialMatchId={motionMatchId}
                onClearInitialMatch={() => setMotionMatchId(null)}
                onSaveTournamentScore={handleSaveScore}
                onOpenAdminLogin={openAdminModal}
              />
            )}

            {activeTab === 'notifications' && (
              <NotificationsView
                state={displayedState}
                isAdmin={effectiveIsAdmin}
                audioSettings={audioSettings}
                speakingId={announcerSnap.speakingId}
                loadingSpeechId={announcerSnap.loadingId}
                speakingTitle={announcerSnap.speakingTitle}
                onUpdateAudioSettings={handleUpdateAudioSettings}
                onTestSpeaker={handleTestSpeaker}
                onStopSpeaker={handleStopSpeaker}
                onSpeakNotification={handleSpeakNotification}
                onSpeakMatch={handleSpeakMatch}
                onCallCourt={handleCallCourt}
              />
            )}
          </div>
        )}
      </main>

      {state && effectiveIsAdmin && (
        <>
          <ScoreDrawer
            match={scoringMatch}
            allMatches={state.matches}
            courtsCount={state.courtsCount}
            qualifyingFormat={activeQualifyingFormat}
            finalFormat={activeFinalFormat}
            onClose={() => setScoringMatch(null)}
            onSave={handleSaveScore}
          />
          <ScheduleDrawer
            match={schedulingMatch}
            courtsCount={state.courtsCount}
            onClose={() => setSchedulingMatch(null)}
            onSave={handleSaveSchedule}
          />
          <AthleteFormModal
            open={athleteFormModal.open}
            editing={athleteFormModal.editing}
            onClose={() => setAthleteFormModal({ open: false, editing: null })}
            onSave={async (payload, editingId) => {
              if (editingId) {
                await handleUpdateAthlete(editingId, payload);
              } else {
                await handleAddAthlete(payload);
              }
            }}
          />
        </>
      )}

      {state && displayedState && (
        <>
          <AthleteDrawModal
            athlete={activeDrawAthlete}
            initialCategory={drawTarget?.category}
            state={displayedState}
            isAdmin={effectiveIsAdmin}
            speakingId={announcerSnap.speakingId}
            loadingSpeechId={announcerSnap.loadingId}
            onClose={() => setDrawTarget(null)}
            onDrawForAthlete={handleDrawForAthlete}
            onUpdateCategoryPartnerTiers={handleUpdateCategoryPartnerTiers}
            onEditAthlete={(ath) => setAthleteFormModal({ open: true, editing: ath })}
            onDeleteAthlete={handleDeleteAthlete}
            onSpeakDrawResult={handleSpeakDrawPair}
            onOpenAdminLogin={openAdminModal}
          />
          <TournamentPosterModal
            open={posterModal.open}
            initialScope={posterModal.scope}
            state={displayedState}
            onClose={() => setPosterModal((prev) => ({ ...prev, open: false }))}
          />
          <TournamentManagerModal
            open={tournamentModal.open}
            initialView={tournamentModal.view}
            activeState={state}
            viewingState={viewingState}
            activeTournamentId={activeTournamentId || state.id}
            tournaments={tournaments}
            isAdmin={isAdmin}
            onClose={() => setTournamentModal((prev) => ({ ...prev, open: false }))}
            onOpenAdminLogin={() => {
              setTournamentModal((prev) => ({ ...prev, open: false }));
              void openAdminModal();
            }}
            onViewTournament={handleViewTournament}
            onActivateTournament={handleActivateTournament}
            onCompleteTournament={handleCompleteTournament}
            onReopenTournament={handleReopenTournament}
            onDeleteTournament={handleDeleteTournament}
            onCreateTournament={handleCreateTournament}
            onFetchTournamentState={handleFetchTournamentState}
          />
        </>
      )}

      <AdminAuthModal
        open={adminModalOpen}
        authStatus={authStatus}
        onClose={() => setAdminModalOpen(false)}
        onAuthenticated={handleAuthenticated}
        onRefreshAuthStatus={() => refreshAuthStatus(adminToken)}
      />
    </div>
  );
}
