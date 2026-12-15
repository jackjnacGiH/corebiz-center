import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { fetchProfile, supabase, type Profile, type Session } from './supabase';
import { clearListCache } from './cache';

interface AuthContextValue {
  session: Session | null;
  profile: Profile | null;
  profileIssue: 'missing' | 'unavailable' | null;
  loading: boolean;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);
const AUTH_BOOTSTRAP_TIMEOUT_MS = 8_000;
const PROFILE_LOAD_TIMEOUT_MS = [10_000, 15_000] as const;
const PROFILE_RETRY_BACKOFF_MS = 1_000;
const PROFILE_BACKGROUND_RETRY_DELAY_MS = 15_000;
const SESSION_REFRESH_TIMEOUT_MS = 5_000;
const PROFILE_ERROR_RETRY_DELAY_MS = 30_000;
const TOKEN_EXPIRY_SKEW_MS = 30_000;

function isTransientProfileError(error: unknown) {
  const name = typeof error === 'object' && error && 'name' in error ? String(error.name) : '';
  const message = typeof error === 'object' && error && 'message' in error ? String(error.message) : '';
  return (
    name === 'TypeError' ||
    name === 'SyntaxError' ||
    message === 'Profile request timed out' ||
    /Profile request failed \((408|429|500|502|503|504|520|521|522|523|524)\)/.test(message)
  );
}

function isUnauthorizedProfileError(error: unknown) {
  const message = typeof error === 'object' && error && 'message' in error ? String(error.message) : '';
  return /Profile request failed \(401\)/.test(message);
}

function isSessionTokenExpiredOrMissing(s: Session | null) {
  if (!s?.access_token) return true;
  if (typeof s.expires_at === 'number') {
    return s.expires_at * 1000 <= Date.now() + TOKEN_EXPIRY_SKEW_MS;
  }
  return false;
}

function syncRealtimeAuth(s: Session | null) {
  if (s?.access_token) {
    (supabase as unknown as { realtime?: { setAuth?: (token: string) => void } }).realtime?.setAuth?.(s.access_token);
  }
}

function waitRetryDelay(delayMs: number, registerCancel: (cancel: () => void) => void): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (completed: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(completed);
    };
    const timer = window.setTimeout(() => finish(true), delayMs);
    registerCancel(() => finish(false));
  });
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string, onTimeout: () => void): Promise<T> {
  let timer: number | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = window.setTimeout(() => {
          reject(new Error(message));
          onTimeout();
        }, timeoutMs);
      }),
    ]);
  } finally {
    window.clearTimeout(timer);
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileIssue, setProfileIssue] = useState<'missing' | 'unavailable' | null>(null);
  const [loading, setLoading] = useState(true);
  const profileLoadVersion = useRef(0);
  const activeSession = useRef<Session | null | undefined>(undefined);
  const currentProfileRef = useRef<Profile | null>(null);
  const profileIssueRef = useRef<'missing' | 'unavailable' | null>(null);
  const profileLoadingFor = useRef<string | null>(null);
  const profileResolvedFor = useRef<string | null>(null);
  const profileUnavailableAt = useRef(0);
  const profileRequest = useRef<AbortController | null>(null);
  const profileRetryCancel = useRef<(() => void) | null>(null);
  const backgroundRetryTimer = useRef<number | undefined>(undefined);
  const refreshingTokenRef = useRef(false);

  const cancelPendingProfileWork = useCallback(() => {
    profileRequest.current?.abort();
    profileRetryCancel.current?.();
    profileRetryCancel.current = null;
    if (backgroundRetryTimer.current !== undefined) {
      window.clearTimeout(backgroundRetryTimer.current);
      backgroundRetryTimer.current = undefined;
    }
  }, []);

  const tryRefreshSession = useCallback(async (): Promise<{ session: Session | null; transientError: boolean }> => {
    if (typeof supabase.auth.refreshSession !== 'function') {
      return { session: null, transientError: false };
    }
    refreshingTokenRef.current = true;
    try {
      const { data, error } = await withTimeout(
        supabase.auth.refreshSession(),
        SESSION_REFRESH_TIMEOUT_MS,
        'Session refresh timed out',
        () => {}
      );
      if (error) {
        const status = typeof error === 'object' && error && 'status' in error ? Number(error.status) : 0;
        const transientError =
          status === 408 || status === 429 || status >= 500 || isTransientProfileError(error);
        return { session: null, transientError };
      }
      return { session: data?.session ?? null, transientError: false };
    } catch (error) {
      return {
        session: null,
        transientError:
          (error instanceof Error && error.message === 'Session refresh timed out') ||
          isTransientProfileError(error),
      };
    } finally {
      refreshingTokenRef.current = false;
    }
  }, []);

  const loadProfile = useCallback(async function runLoadProfile(
    s: Session | null,
    version = ++profileLoadVersion.current,
    background = false,
    allowBackgroundRetry = true
  ) {
    // An auth event can supersede a deferred query before it even starts.
    if (version !== profileLoadVersion.current) return;
    cancelPendingProfileWork();
    profileLoadingFor.current = s?.user.id ?? null;
    if (!background) setLoading(true);

    if (!s) {
      if (version === profileLoadVersion.current) {
        profileLoadingFor.current = null;
        profileResolvedFor.current = null;
        currentProfileRef.current = null;
        profileIssueRef.current = null;
        setProfile(null);
        setProfileIssue(null);
        setLoading(false);
      }
      return;
    }

    let p: Profile | null = null;
    let issue: 'missing' | 'unavailable' | null = null;
    let transientFailure = false;
    let lastError: unknown = null;

    for (const [attempt, timeoutMs] of PROFILE_LOAD_TIMEOUT_MS.entries()) {
      const controller = new AbortController();
      profileRequest.current = controller;
      const usedToken = activeSession.current?.user.id === s.user.id
        ? activeSession.current.access_token
        : s.access_token;
      try {
        p = await withTimeout(
          fetchProfile(s.user.id, controller.signal, usedToken),
          timeoutMs,
          'Profile request timed out',
          () => controller.abort()
        );
        issue = p ? null : 'missing';
        transientFailure = false;
        break;
      } catch (error) {
        if (version !== profileLoadVersion.current) return;
        lastError = error;

        // Recover from a stale-token 401 race on attempt 0 by picking up a newer
        // session token or refreshing the session before retrying once.
        if (attempt < PROFILE_LOAD_TIMEOUT_MS.length - 1 && isUnauthorizedProfileError(error)) {
          const currentActive = activeSession.current;
          if (
            currentActive?.user.id === s.user.id &&
            currentActive.access_token &&
            currentActive.access_token !== usedToken
          ) {
            continue;
          }
          const { session: refreshed, transientError } = await tryRefreshSession();
          if (version !== profileLoadVersion.current) return;
          if (
            refreshed?.user.id === s.user.id &&
            refreshed.access_token &&
            refreshed.access_token !== usedToken
          ) {
            activeSession.current = refreshed;
            syncRealtimeAuth(refreshed);
            setSession(refreshed);
            continue;
          }
          const latestActive = activeSession.current;
          if (
            latestActive?.user.id === s.user.id &&
            latestActive.access_token &&
            latestActive.access_token !== usedToken
          ) {
            continue;
          }
          transientFailure = transientError;
          issue = 'unavailable';
          break;
        }

        // Supabase/Cloudflare can briefly return a gateway/service/network error
        // while warming up. Back off briefly before reusing the second attempt.
        const transient = isTransientProfileError(error);
        if (attempt < PROFILE_LOAD_TIMEOUT_MS.length - 1 && transient) {
          const completed = await waitRetryDelay(PROFILE_RETRY_BACKOFF_MS, (cancel) => {
            profileRetryCancel.current = cancel;
          });
          profileRetryCancel.current = null;
          if (!completed || version !== profileLoadVersion.current) return;
          continue;
        }

        // A genuine failure still denies access unless a verified active session
        // hit a transient error during background token revalidation.
        transientFailure = transient;
        issue = 'unavailable';
        break;
      } finally {
        if (profileRequest.current === controller) profileRequest.current = null;
        controller.abort();
      }
    }

    if (version !== profileLoadVersion.current) return;

    profileLoadingFor.current = null;

    // Never kick out an already-verified active session on a transient failure
    // during background TOKEN_REFRESHED revalidation. Real revocations
    // (missing profile, is_active: false, or 403/401 rejection) still apply.
    if (
      background &&
      issue === 'unavailable' &&
      transientFailure &&
      profileResolvedFor.current === s.user.id &&
      currentProfileRef.current?.id === s.user.id &&
      currentProfileRef.current.is_active
    ) {
      console.warn?.('[auth] Background profile revalidation failed transiently; keeping verified session', lastError);
      if (allowBackgroundRetry) {
        backgroundRetryTimer.current = window.setTimeout(() => {
          backgroundRetryTimer.current = undefined;
          if (version !== profileLoadVersion.current) return;
          const latestSession = activeSession.current?.user.id === s.user.id ? activeSession.current : s;
          void runLoadProfile(latestSession, version, true, false);
        }, PROFILE_BACKGROUND_RETRY_DELAY_MS);
      }
      setLoading(false);
      return;
    }

    if (issue === 'unavailable') {
      console.error('[auth] Unable to load profile', lastError);
    }

    profileResolvedFor.current = issue === 'unavailable' ? null : s.user.id;
    currentProfileRef.current = issue === null ? p : null;
    profileIssueRef.current = issue;
    profileUnavailableAt.current = issue === 'unavailable' ? Date.now() : 0;
    setProfile(p);
    setProfileIssue(issue);
    setLoading(false);
  }, [cancelPendingProfileWork, tryRefreshSession]);

  const refresh = useCallback(async () => {
    const version = ++profileLoadVersion.current;
    cancelPendingProfileWork();
    const current = activeSession.current ?? null;
    profileLoadingFor.current = current?.user.id ?? null;
    if (current) setLoading(true);

    let freshSession: Session | null = current;
    if (typeof supabase.auth.getSession === 'function') {
      try {
        const { data, error } = await withTimeout(
          supabase.auth.getSession(),
          SESSION_REFRESH_TIMEOUT_MS,
          'Session read timed out',
          () => {}
        );
        if (!error && data?.session) {
          freshSession = data.session;
        }
      } catch {
        // Safely fall back to activeSession.current
      }
    }

    if (version !== profileLoadVersion.current) return;

    const updatedActive = activeSession.current;
    if (updatedActive && updatedActive !== current && updatedActive.user.id === current?.user.id) {
      freshSession = updatedActive;
    }

    const shouldRefreshToken =
      (freshSession !== null && isSessionTokenExpiredOrMissing(freshSession)) ||
      profileIssueRef.current === 'unavailable';

    if (shouldRefreshToken) {
      const { session: refreshed } = await tryRefreshSession();
      if (version !== profileLoadVersion.current) return;
      if (refreshed?.access_token) {
        freshSession = refreshed;
      }
    }

    if (version !== profileLoadVersion.current) return;

    if (freshSession && freshSession !== activeSession.current) {
      if (activeSession.current && activeSession.current.user.id !== freshSession.user.id) {
        clearListCache();
        currentProfileRef.current = null;
        profileResolvedFor.current = null;
      }
      activeSession.current = freshSession;
      syncRealtimeAuth(freshSession);
      setSession(freshSession);
    }

    await loadProfile(freshSession, version);
  }, [cancelPendingProfileWork, loadProfile, tryRefreshSession]);

  useEffect(() => {
    let timer: number | undefined;
    let disposed = false;
    const versions = profileLoadVersion;

    const applySession = (s: Session | null) => {
      if (disposed) return;
      window.clearTimeout(bootstrapTimer);
      const version = ++versions.current;
      cancelPendingProfileWork();
      // List requests are shared only within one authenticated identity. Clear
      // both cached results and pending reads before the next user can mount.
      if (activeSession.current === undefined || activeSession.current?.user.id !== s?.user.id) {
        clearListCache();
      }
      activeSession.current = s;
      currentProfileRef.current = null;
      profileIssueRef.current = null;
      profileLoadingFor.current = s?.user.id ?? null;
      profileResolvedFor.current = null;
      profileUnavailableAt.current = 0;
      syncRealtimeAuth(s);
      setSession(s);
      setProfile(null);
      setProfileIssue(null);
      // Keep protected routes in their loading state until the matching profile
      // is ready. Supabase calls made directly inside this callback can deadlock,
      // so defer the profile query until after the auth callback returns.
      setLoading(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void loadProfile(s, version);
      }, 0);
    };

    // Neither a browser-storage lock nor a stalled SDK initialization may keep
    // the application on a permanent loading screen.
    const bootstrapTimer = window.setTimeout(() => {
      if (activeSession.current === undefined) {
        console.error('[auth] Session initialization timed out');
        applySession(null);
      }
    }, AUTH_BOOTSTRAP_TIMEOUT_MS);

    // Subscribe before reading storage so sign-in/out events cannot be missed
    // while the stored session is being read. Supabase calls remain outside the
    // auth callback to avoid the documented onAuthStateChange deadlock.
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      // SIGNED_IN can also fire when an existing tab regains focus. Reusing
      // the same verified profile avoids blanking the whole app and repeating
      // a query on every focus; a real token refresh still revalidates it.
      const sameUser = !!s && activeSession.current?.user.id === s.user.id;
      if (sameUser && event === 'TOKEN_REFRESHED' && refreshingTokenRef.current) {
        activeSession.current = s;
        syncRealtimeAuth(s);
        setSession(s);
        return;
      }
      // Retain the verified screen and drafts while checking the new token.
      // Missing/inactive/non-transient failures still revoke access.
      if (
        sameUser &&
        event === 'TOKEN_REFRESHED' &&
        profileResolvedFor.current === s.user.id &&
        profileLoadingFor.current !== s.user.id
      ) {
        activeSession.current = s;
        syncRealtimeAuth(s);
        setSession(s);
        const version = ++versions.current;
        cancelPendingProfileWork();
        window.clearTimeout(timer);
        timer = window.setTimeout(() => { void loadProfile(s, version, true); }, 0);
        return;
      }
      if (sameUser && event !== 'USER_UPDATED' && (
        profileLoadingFor.current === s.user.id ||
        ((event === 'SIGNED_IN' || event === 'INITIAL_SESSION') &&
          (profileResolvedFor.current === s.user.id ||
            Date.now() - profileUnavailableAt.current < PROFILE_ERROR_RETRY_DELAY_MS))
      )) {
        activeSession.current = s;
        syncRealtimeAuth(s);
        setSession(s);
        return;
      }
      applySession(s);
    });

    void supabase.auth.getSession()
      .then(({ data, error }) => {
        if (error) throw error;
        if (activeSession.current === undefined) applySession(data.session);
      })
      .catch(() => {
        if (activeSession.current === undefined) applySession(null);
      });

    return () => {
      disposed = true;
      ++versions.current;
      window.clearTimeout(timer);
      window.clearTimeout(bootstrapTimer);
      cancelPendingProfileWork();
      sub.subscription.unsubscribe();
    };
  }, [cancelPendingProfileWork, loadProfile]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      profile,
      profileIssue,
      loading,
      refresh,
    }),
    [session, profile, profileIssue, loading, refresh]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
