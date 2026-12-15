import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { clearListCache, hasCache, swrList } from '../frontend/src/lib/cache.ts';

const source = readFileSync(new URL('../frontend/src/lib/AuthProvider.tsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
}).outputText;
const session = (id, token = 'first') => ({ user: { id }, access_token: token });
const profile = (id, changes = {}) => ({ id, role: 'staff', is_active: true, ...changes });
const settle = async () => {
  await new Promise(resolve => setImmediate(resolve));
  for (let index = 0; index < 5; index += 1) await Promise.resolve();
};

// Run the actual provider with deterministic hooks, auth notifications and a
// manual timer queue. This covers races without a DOM or a real signed-in user.
function mount(initialSession, options = {}) {
  const slots = [];
  const effects = [];
  const timers = new Map();
  const requests = [];
  const diagnostics = [];
  const warnings = [];
  const realtimeTokens = [];
  let cursor = 0;
  let nextTimer = 0;
  let listener;
  let insideAuthCallback = false;
  let sessionReads = 0;
  let refreshCalls = 0;
  let cacheClears = 0;
  let stateWrites = 0;
  let storedSession = initialSession;
  const sameDeps = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  const memo = (factory, deps) => {
    const index = cursor++;
    if (!slots[index] || !sameDeps(slots[index].deps, deps)) slots[index] = { value: factory(), deps };
    return slots[index].value;
  };
  const react = {
    createContext: () => ({ Provider: 'provider' }),
    useContext: () => { throw new Error('No consumer needed'); },
    useRef: value => {
      const index = cursor++;
      slots[index] ??= { current: value };
      return slots[index];
    },
    useState: initial => {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial;
      return [slots[index], value => {
        ++stateWrites;
        slots[index] = typeof value === 'function' ? value(slots[index]) : value;
      }];
    },
    useMemo: memo,
    useCallback: (callback, deps) => memo(() => callback, deps),
    useEffect: (setup, deps) => {
      const index = cursor++;
      if (!slots[index] || !sameDeps(slots[index].deps, deps)) {
        effects.push(() => {
          slots[index]?.cleanup?.();
          slots[index] = { deps, setup, cleanup: setup() };
        });
      }
    },
  };
  const emit = (event, value) => {
    storedSession = value;
    insideAuthCallback = true;
    try { listener?.(event, value); } finally { insideAuthCallback = false; }
  };
  const exports = {};
  runInNewContext(compiled, {
    exports,
    AbortController,
    require: name => {
      if (name === 'react') return react;
      if (name === 'react/jsx-runtime') return { jsx: (_type, props) => props };
      if (name === './cache') return { clearListCache: () => { ++cacheClears; clearListCache(); } };
      if (name !== './supabase') throw new Error(`Unexpected dependency ${name}`);
      return {
        supabase: {
          realtime: {
            setAuth: token => { realtimeTokens.push(token); },
          },
          auth: {
            getSession: async () => {
              ++sessionReads;
              if (options.hangSessionRead) return new Promise(() => {});
              if (options.getSession) return options.getSession(storedSession);
              return { data: { session: storedSession }, error: null };
            },
            refreshSession: async () => {
              ++refreshCalls;
              if (options.refreshSession) return options.refreshSession({ emit, storedSession });
              return { data: { session: storedSession }, error: null };
            },
            onAuthStateChange: callback => {
              listener = callback;
              if (options.emitInitial !== false) {
                queueMicrotask(() => {
                  if (listener === callback) emit('INITIAL_SESSION', initialSession);
                });
              }
              return { data: { subscription: { unsubscribe: () => { listener = undefined; } } } };
            },
          },
        },
        fetchProfile: (id, signal, token) => {
          assert.equal(insideAuthCallback, false, 'Supabase query must run after the auth callback');
          return new Promise((resolve, reject) => requests.push({ id, signal, token, resolve, reject }));
        },
      };
    },
    console: {
      error: message => diagnostics.push(message),
      warn: message => warnings.push(message),
    },
    window: {
      setTimeout: (callback, delay = 0) => { timers.set(++nextTimer, { callback, delay }); return nextTimer; },
      clearTimeout: id => timers.delete(id),
    },
  });
  const render = () => {
    cursor = 0;
    const value = exports.AuthProvider({ children: 'child' }).value;
    while (effects.length) effects.shift()();
    return value;
  };
  render();
  return {
    emit, requests, diagnostics, warnings, realtimeTokens,
    get value() { return render(); },
    get sessionReads() { return sessionReads; },
    get refreshCalls() { return refreshCalls; },
    get cacheClears() { return cacheClears; },
    get stateWrites() { return stateWrites; },
    get pendingTimers() { return timers.size; },
    get timerDelays() { return [...timers.values()].map(({ delay }) => delay); },
    get pendingImmediateTimers() {
      return [...timers.values()].filter(({ delay }) => delay === 0).length;
    },
    runTimers(maxDelay = 0) {
      for (const [id, timer] of [...timers]) {
        if (timer.delay > maxDelay) continue;
        timers.delete(id);
        timer.callback();
      }
    },
    unmount() { for (const slot of slots) slot?.cleanup?.(); },
    replayEffects() {
      for (const slot of slots) {
        if (!slot?.setup) continue;
        slot.cleanup?.();
        slot.cleanup = slot.setup();
      }
    },
  };
}

test('bootstrap races INITIAL_SESSION with one session read without duplicating the profile query', async () => {
  const h = mount(session('a'));
  assert.equal(h.value.loading, true);
  await settle();
  assert.equal(h.sessionReads, 1);
  assert.equal(h.requests.length, 0);
  h.runTimers();
  assert.equal(h.requests.length, 1);
  h.requests[0].resolve(profile('a'));
  await settle();
  assert.equal(h.value.profile.id, 'a');
  assert.equal(h.value.profileIssue, null);
  assert.equal(h.value.loading, false);
  h.unmount();
});

test('stored-session fallback exits loading when INITIAL_SESSION is not emitted', async () => {
  const h = mount(session('fallback'), { emitInitial: false });
  await settle();
  assert.equal(h.sessionReads, 1);
  h.runTimers();
  assert.equal(h.requests.length, 1);
  h.requests[0].resolve(profile('fallback'));
  await settle();
  assert.equal(h.value.session.user.id, 'fallback');
  assert.equal(h.value.profile.id, 'fallback');
  assert.equal(h.value.loading, false);
  h.unmount();
});

test('hard timeout releases loading when auth initialization never returns', async () => {
  const h = mount(null, { emitInitial: false, hangSessionRead: true });
  await settle();
  assert.equal(h.value.loading, true);
  h.runTimers(8_000);
  h.runTimers();
  await settle();
  assert.equal(h.value.session, null);
  assert.equal(h.value.profile, null);
  assert.equal(h.value.loading, false);
  assert.equal(h.diagnostics.includes('[auth] Session initialization timed out'), true);
  h.unmount();
});

test('profile timeout releases loading as unavailable while preserving the session', async () => {
  const h = mount(session('slow-profile'));
  await settle();
  h.runTimers();
  assert.equal(h.requests.length, 1);
  assert.equal(h.value.loading, true);
  assert.deepEqual(h.timerDelays, [10_000]);
  h.runTimers(10_000);
  await settle();
  assert.equal(h.requests.length, 1, 'retry must wait for backoff delay');
  assert.deepEqual(h.timerDelays, [1_000]);
  h.runTimers(1_000);
  await settle();
  assert.equal(h.requests.length, 2);
  assert.deepEqual(h.timerDelays, [15_000]);
  h.runTimers(15_000);
  await settle();
  assert.equal(h.value.profile, null);
  assert.equal(h.value.profileIssue, 'unavailable');
  assert.equal(h.value.session.user.id, 'slow-profile');
  assert.equal(h.value.loading, false);
  assert.equal(h.diagnostics.includes('[auth] Unable to load profile'), true);
  h.unmount();
});

test('transient Supabase/Cloudflare service failures retry with backoff before denying access', async () => {
  for (const status of [500, 522, 429, 503]) {
    const h = mount(session(`recovering-${status}`));
    await settle();
    h.runTimers();
    assert.equal(h.requests.length, 1);
    h.requests[0].reject(new Error(`Profile request failed (${status})`));
    await settle();
    assert.equal(h.requests.length, 1, `status ${status} waits for retry backoff`);
    assert.deepEqual(h.timerDelays, [1_000]);
    h.runTimers(1_000);
    await settle();
    assert.equal(h.requests.length, 2);
    assert.equal(h.value.loading, true);
    h.requests[1].resolve(profile(`recovering-${status}`, { role: 'owner' }));
    await settle();
    assert.equal(h.value.profile.role, 'owner');
    assert.equal(h.value.profileIssue, null);
    assert.equal(h.value.loading, false);
    h.unmount();
  }
});

test('empty or failed stored-session initialization exits loading without any profile access', async () => {
  // auth-js reports INITIAL_SESSION null both for no stored session and for a
  // failed stored-session recovery. The provider must handle this single path.
  const h = mount(null);
  await settle();
  h.runTimers();
  assert.equal(h.requests.length, 0);
  assert.equal(h.value.session, null);
  assert.equal(h.value.profile, null);
  assert.equal(h.value.loading, false);
  h.unmount();
});

test('token refresh and user update revalidate permissions while a repeated sign-in reuses the verified profile', async () => {
  const h = mount(session('a'));
  await settle();
  h.runTimers();
  h.requests[0].resolve(profile('a', { role: 'owner' }));
  await settle();

  h.emit('SIGNED_IN', session('a', 'same-user'));
  assert.equal(h.value.loading, false);
  assert.equal(h.value.profile.role, 'owner');
  assert.equal(h.requests.length, 1);

  for (const [index, event] of ['TOKEN_REFRESHED', 'USER_UPDATED'].entries()) {
    h.emit(event, session('a', `token-${index}`));
    assert.equal(h.value.loading, event !== 'TOKEN_REFRESHED');
    assert.equal(h.value.profile?.role ?? null, event === 'TOKEN_REFRESHED' ? 'owner' : null);
    h.runTimers();
    assert.equal(h.requests.length, index + 2);
    h.requests[index + 1].resolve(profile('a', { role: 'viewer', is_active: false }));
    await settle();
    assert.equal(h.value.profile.role, 'viewer');
    assert.equal(h.value.profile.is_active, false);
    assert.equal(h.value.loading, false);
  }
  h.unmount();
});

test('background token verification keeps the screen mounted, then fails closed on unavailable or missing profile', async () => {
  for (const result of ['missing', 'unavailable']) {
    const h = mount(session('a'));
    await settle(); h.runTimers();
    h.requests[0].resolve(profile('a')); await settle();
    h.emit('TOKEN_REFRESHED', session('a', 'fresh'));
    assert.equal(h.value.loading, false);
    assert.equal(h.value.profile.id, 'a');
    h.runTimers();
    assert.equal(h.value.loading, false);
    if (result === 'missing') h.requests[1].resolve(null);
    else h.requests[1].reject(new Error('Profile request failed (403)'));
    await settle();
    assert.equal(h.value.profile, null);
    assert.equal(h.value.profileIssue, result);
    assert.equal(h.value.loading, false);
    h.unmount();
  }
});

test('a switched account invalidates an in-flight profile before its deferred query starts', async () => {
  const h = mount(session('a'));
  await settle();
  h.runTimers();
  h.emit('SIGNED_IN', session('b'));
  h.requests[0].resolve(profile('a', { role: 'owner' }));
  await settle();
  assert.equal(h.value.session.user.id, 'b');
  assert.equal(h.value.profile, null);
  assert.equal(h.value.loading, true);
  h.runTimers();
  assert.equal(h.requests[1].id, 'b');
  h.requests[1].resolve(profile('b'));
  await settle();
  assert.equal(h.value.profile.id, 'b');
  h.unmount();
});

test('signout cannot be reversed by a late profile response or obsolete queued auth event', async () => {
  const h = mount(session('a'));
  await settle();
  h.runTimers();
  h.emit('SIGNED_IN', session('b'));
  h.emit('SIGNED_OUT', null);
  assert.equal(h.pendingImmediateTimers, 1);
  h.requests[0].resolve(profile('a'));
  await settle();
  h.runTimers();
  assert.equal(h.requests.length, 1, 'obsolete account b must not issue a query');
  assert.equal(h.value.session, null);
  assert.equal(h.value.profile, null);
  assert.equal(h.value.loading, false);
  h.unmount();
});

test('explicit refresh always requests fresh data and uses the current account, not a stale closure', async () => {
  const h = mount(session('a'));
  await settle();
  h.runTimers();
  const oldRefresh = h.value.refresh;
  const refreshingA = oldRefresh();
  await settle();
  assert.equal(h.requests.length, 2);
  h.requests[1].resolve(profile('a', { role: 'viewer' }));
  await refreshingA;
  h.requests[0].resolve(profile('a', { role: 'owner' }));
  await settle();
  assert.equal(h.value.profile.role, 'viewer');
  h.emit('SIGNED_IN', session('b'));
  const refreshingB = oldRefresh();
  await settle();
  assert.equal(h.requests[2].id, 'b');
  h.runTimers();
  assert.equal(h.requests.length, 3, 'explicit refresh supersedes the older queued load');
  h.requests[2].resolve(profile('b'));
  await refreshingB;
  assert.equal(h.value.profile.id, 'b');
  h.unmount();
});

test('missing and rejected profile reads remain distinct and fail closed without stale access', async () => {
  const h = mount(session('a'));
  await settle();
  h.runTimers();
  h.requests[0].resolve(null);
  await settle();
  assert.equal(h.value.loading, false);
  assert.equal(h.value.profile, null);
  assert.equal(h.value.profileIssue, 'missing');
  h.emit('TOKEN_REFRESHED', session('a', 'refreshed'));
  h.runTimers();
  h.requests[1].reject(new Error('test network failure'));
  await settle();
  assert.equal(h.value.loading, false);
  assert.equal(h.value.profile, null);
  assert.equal(h.value.profileIssue, 'unavailable');
  assert.equal(h.diagnostics.length, 1);
  h.unmount();
});

test('retry after a transient profile failure restores access without a new sign-in', async () => {
  const h = mount(session('a'));
  await settle();
  h.runTimers();
  h.requests[0].reject(new Error('temporary provider failure'));
  await settle();
  assert.equal(h.value.profileIssue, 'unavailable');
  assert.equal(h.value.session.user.id, 'a');

  const retry = h.value.refresh();
  assert.equal(h.value.loading, true);
  await settle();
  assert.equal(h.requests.length, 2);
  h.requests[1].resolve(profile('a', { role: 'owner' }));
  await retry;
  assert.equal(h.value.profile.role, 'owner');
  assert.equal(h.value.profileIssue, null);
  assert.equal(h.value.session.user.id, 'a');
  h.unmount();
});

test('effect cleanup cancels queued reads and makes in-flight responses inert', async () => {
  const queued = mount(session('a'));
  await settle();
  queued.unmount();
  queued.runTimers();
  assert.equal(queued.requests.length, 0);
  const pending = mount(session('b'));
  await settle();
  pending.runTimers();
  pending.unmount();
  const writes = pending.stateWrites;
  pending.requests[0].resolve(profile('b'));
  await settle();
  assert.equal(pending.stateWrites, writes);
});

test('StrictMode setup-cleanup-setup keeps one active bootstrap subscription', async () => {
  const h = mount(session('a'));
  h.replayEffects();
  await settle();
  h.runTimers();
  assert.equal(h.requests.length, 1);
  h.requests[0].resolve(profile('a'));
  await settle();
  assert.equal(h.value.loading, false);
  assert.equal(h.value.profile.id, 'a');
  h.unmount();
});

test('initial identity, account switch and signout clear lists while same-user auth events preserve the cache', async () => {
  await swrList('auth-before-initial', async () => ['previous provider']);
  const h = mount(session('a'));
  await settle();
  assert.equal(h.cacheClears, 1);
  assert.equal(hasCache('auth-before-initial'), false);
  await swrList('auth-user-a', async () => ['a']);
  h.emit('SIGNED_IN', session('a'));
  h.emit('TOKEN_REFRESHED', session('a', 'new-token'));
  assert.equal(h.cacheClears, 1);
  assert.equal(hasCache('auth-user-a'), true);
  h.emit('SIGNED_IN', session('b'));
  assert.equal(h.cacheClears, 2);
  assert.equal(hasCache('auth-user-a'), false);
  await swrList('auth-user-b', async () => ['b']);
  h.emit('SIGNED_OUT', null);
  assert.equal(h.cacheClears, 3);
  assert.equal(hasCache('auth-user-b'), false);
  h.runTimers();
  h.unmount();
});

test('a new user never joins or caches a previous users in-flight list request', async () => {
  const h = mount(session('a'));
  await settle();
  let resolveA;
  const oldRead = swrList('auth-pending', () => new Promise(resolve => { resolveA = resolve; }));
  await settle();
  h.emit('SIGNED_IN', session('b'));
  let bReads = 0;
  const newRead = swrList('auth-pending', async () => { ++bReads; return ['user-b-only']; });
  assert.deepEqual(await newRead, ['user-b-only']);
  assert.equal(bReads, 1);
  resolveA(['user-a-only']);
  await oldRead;
  assert.deepEqual(await swrList('auth-pending', async () => []), ['user-b-only']);
  h.unmount();
});

test('a null initial session clears any lists retained from a previous provider lifecycle', async () => {
  await swrList('auth-signed-out', async () => ['old data']);
  const h = mount(null);
  await settle();
  assert.equal(h.cacheClears, 1);
  assert.equal(hasCache('auth-signed-out'), false);
  h.runTimers();
  assert.equal(h.value.loading, false);
  h.unmount();
});

test('background TOKEN_REFRESHED transient failure preserves existing verified profile and schedules one quiet retry', async () => {
  const h = mount(session('a', 'tok-1'));
  await settle();
  h.runTimers();
  h.requests[0].resolve(profile('a', { role: 'owner' }));
  await settle();

  h.emit('TOKEN_REFRESHED', session('a', 'tok-2'));
  h.runTimers();
  assert.equal(h.requests.length, 2);
  h.requests[1].reject(new Error('Profile request failed (522)'));
  await settle();
  h.runTimers(1_000);
  await settle();
  assert.equal(h.requests.length, 3);
  h.requests[2].reject(new TypeError('Failed to fetch'));
  await settle();

  // Existing verified active profile stays mounted — user is NOT kicked out
  assert.equal(h.value.profile.id, 'a');
  assert.equal(h.value.profile.role, 'owner');
  assert.equal(h.value.profileIssue, null);
  assert.equal(h.value.loading, false);
  assert.equal(h.warnings.length, 1);
  assert.deepEqual(h.timerDelays, [15_000]);

  // Quiet 15s background retry runs and if it also fails transiently, keeps profile without looping forever
  h.runTimers(15_000);
  await settle();
  assert.equal(h.requests.length, 4);
  h.requests[3].reject(new Error('Profile request failed (504)'));
  await settle();
  h.runTimers(1_000);
  await settle();
  assert.equal(h.requests.length, 5);
  h.requests[4].reject(new Error('Profile request failed (500)'));
  await settle();
  assert.equal(h.value.profile.id, 'a');
  assert.equal(h.value.profileIssue, null);
  assert.equal(h.pendingTimers, 0, 'only ONE quiet background retry is scheduled');
  h.unmount();
});

test('background TOKEN_REFRESHED still immediately revokes access on is_active: false or missing profile', async () => {
  for (const outcome of ['inactive', 'missing']) {
    const h = mount(session('a', 'tok-1'));
    await settle();
    h.runTimers();
    h.requests[0].resolve(profile('a', { role: 'staff', is_active: true }));
    await settle();

    h.emit('TOKEN_REFRESHED', session('a', 'tok-2'));
    h.runTimers();
    assert.equal(h.requests.length, 2);
    if (outcome === 'inactive') {
      h.requests[1].resolve(profile('a', { role: 'staff', is_active: false }));
    } else {
      h.requests[1].resolve(null);
    }
    await settle();
    if (outcome === 'inactive') {
      assert.equal(h.value.profile.is_active, false);
      assert.equal(h.value.profileIssue, null);
    } else {
      assert.equal(h.value.profile, null);
      assert.equal(h.value.profileIssue, 'missing');
    }
    assert.equal(h.value.loading, false);
    h.unmount();
  }
});

test('quiet background retry timer is cancelled on signout or unmount', async () => {
  const h = mount(session('a', 'tok-1'));
  await settle();
  h.runTimers();
  h.requests[0].resolve(profile('a'));
  await settle();

  h.emit('TOKEN_REFRESHED', session('a', 'tok-2'));
  h.runTimers();
  h.requests[1].reject(new Error('Profile request failed (502)'));
  await settle();
  h.runTimers(1_000);
  await settle();
  h.requests[2].reject(new Error('Profile request failed (502)'));
  await settle();
  assert.deepEqual(h.timerDelays, [15_000]);

  h.emit('SIGNED_OUT', null);
  assert.equal(h.timerDelays.includes(15_000), false, 'signout clears queued background retry');
  h.runTimers(15_000);
  await settle();
  assert.equal(h.requests.length, 3);
  assert.equal(h.value.session, null);
  assert.equal(h.value.profile, null);
  h.unmount();
});

test('401 triggers token refresh and succeeds on retry with fresh access token', async () => {
  const refreshed = session('a', 'fresh-jwt');
  const h = mount(session('a', 'stale-jwt'), {
    refreshSession: async ({ emit }) => {
      emit('TOKEN_REFRESHED', refreshed);
      return { data: { session: refreshed }, error: null };
    },
  });
  await settle();
  h.runTimers();
  assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].token, 'stale-jwt');
  h.requests[0].reject(new Error('Profile request failed (401)'));
  await settle();
  assert.equal(h.refreshCalls, 1);
  assert.equal(h.requests.length, 2);
  assert.equal(h.requests[1].token, 'fresh-jwt');
  assert.equal(h.realtimeTokens.at(-1), 'fresh-jwt');
  h.requests[1].resolve(profile('a', { role: 'admin' }));
  await settle();
  assert.equal(h.value.profile.role, 'admin');
  assert.equal(h.value.profileIssue, null);
  assert.equal(h.value.loading, false);
  h.unmount();
});

test('TOKEN_REFRESHED during initial load updates realtime auth and supplies fresh token to 401 retry', async () => {
  const h = mount(session('a', 'old-jwt'));
  await settle();
  h.runTimers();
  assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].token, 'old-jwt');

  // Fresh token arrives while initial load is still in flight
  h.emit('TOKEN_REFRESHED', session('a', 'newer-jwt'));
  assert.equal(h.realtimeTokens.at(-1), 'newer-jwt');
  assert.equal(h.value.session.access_token, 'newer-jwt');

  // First attempt fails with 401 — retry should immediately reuse newer-jwt without refreshSession()
  h.requests[0].reject(new Error('Profile request failed (401)'));
  await settle();
  assert.equal(h.refreshCalls, 0);
  assert.equal(h.requests.length, 2);
  assert.equal(h.requests[1].token, 'newer-jwt');
  h.requests[1].resolve(profile('a', { role: 'owner' }));
  await settle();
  assert.equal(h.value.profile.role, 'owner');
  assert.equal(h.value.loading, false);
  h.unmount();
});

test('refresh() refreshes a stale expired session before reloading profile and safely falls back if refresh fails', async () => {
  const expiredSession = { user: { id: 'a' }, access_token: 'expired-jwt', expires_at: Math.floor(Date.now() / 1000) - 60 };
  const freshSession = { user: { id: 'a' }, access_token: 'brand-new-jwt', expires_at: Math.floor(Date.now() / 1000) + 3600 };
  let failRefresh = false;
  const h = mount(expiredSession, {
    refreshSession: async () => {
      if (failRefresh) return { data: { session: null }, error: new Error('network down') };
      return { data: { session: freshSession }, error: null };
    },
  });
  await settle();
  h.runTimers();
  h.requests[0].reject(new Error('Profile request failed (403)'));
  await settle();
  assert.equal(h.value.profileIssue, 'unavailable');

  // Retry button refreshes the expired token before retrying fetchProfile
  const retry = h.value.refresh();
  await settle();
  assert.equal(h.refreshCalls, 1);
  assert.equal(h.requests.length, 2);
  assert.equal(h.requests[1].token, 'brand-new-jwt');
  h.requests[1].resolve(profile('a', { role: 'owner' }));
  await retry;
  assert.equal(h.value.profile.role, 'owner');
  assert.equal(h.value.session.access_token, 'brand-new-jwt');

  // Safe fallback to current session if refreshSession returns an error
  failRefresh = true;
  const expiredAgain = { user: { id: 'a' }, access_token: 'fallback-jwt', expires_at: Math.floor(Date.now() / 1000) - 60 };
  h.emit('SIGNED_IN', expiredAgain);
  const retryFallback = h.value.refresh();
  await settle();
  assert.equal(h.refreshCalls, 2);
  assert.equal(h.requests.length, 3);
  assert.equal(h.requests[2].token, 'fallback-jwt');
  h.requests[2].resolve(profile('a', { role: 'staff' }));
  await retryFallback;
  assert.equal(h.value.profile.role, 'staff');
  h.unmount();
});

test('TOKEN_REFRESHED during in-flight refresh() on a verified session does not abort refresh() or strand loading=true', async () => {
  let resolveGetSession;
  let getSessionCount = 0;
  const h = mount(session('a', 'tok-1'), {
    getSession: stored => {
      getSessionCount += 1;
      if (getSessionCount === 2) {
        return new Promise(resolve => { resolveGetSession = resolve; });
      }
      return Promise.resolve({ data: { session: stored }, error: null });
    },
  });
  await settle();
  h.runTimers();
  h.requests[0].resolve(profile('a', { role: 'owner' }));
  await settle();
  assert.equal(h.value.loading, false);
  assert.equal(h.value.profile.role, 'owner');

  // Case 1: TOKEN_REFRESHED arrives while refresh() is awaiting getSession()
  const refreshDuringGetSession = h.value.refresh();
  assert.equal(h.value.loading, true);
  h.emit('TOKEN_REFRESHED', session('a', 'tok-2'));
  assert.equal(h.realtimeTokens.at(-1), 'tok-2');
  resolveGetSession({ data: { session: session('a', 'tok-1') }, error: null });
  await settle();
  assert.equal(h.requests.length, 2, 'refresh() must not be aborted by TOKEN_REFRESHED');
  assert.equal(h.requests[1].token, 'tok-2', 'refresh() must use newer TOKEN_REFRESHED token');
  h.requests[1].resolve(profile('a', { role: 'admin' }));
  await refreshDuringGetSession;
  assert.equal(h.value.loading, false);
  assert.equal(h.value.profile.role, 'admin');

  // Case 2: TOKEN_REFRESHED arrives while refresh() is awaiting fetchProfile()
  const refreshDuringFetch = h.value.refresh();
  await settle();
  assert.equal(h.requests.length, 3);
  assert.equal(h.value.loading, true);
  h.emit('TOKEN_REFRESHED', session('a', 'tok-3'));
  assert.equal(h.realtimeTokens.at(-1), 'tok-3');
  h.requests[2].reject(new Error('Profile request failed (401)'));
  await settle();
  assert.equal(h.requests.length, 4, 'in-flight refresh() retries with tok-3 without stranding loading');
  assert.equal(h.requests[3].token, 'tok-3');
  h.requests[3].resolve(profile('a', { role: 'owner' }));
  await refreshDuringFetch;
  assert.equal(h.value.loading, false);
  assert.equal(h.value.profile.role, 'owner');
  assert.equal(h.value.profileIssue, null);
  h.unmount();
});
