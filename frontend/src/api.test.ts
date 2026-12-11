// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { FinoraApi } from './api';

afterEach(() => {
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

it.each([401, 201])('rejects a transaction response (%s) from a superseded session without replay', async status => {
  let completeOldRequest!: (value: Response) => void;
  const oldRequest = new Promise<Response>(resolve => { completeOldRequest = resolve; });
  const fetchMock = vi.fn(async (url: string, options: RequestInit) => {
    if (url.endsWith('/auth/login')) {
      const { username } = JSON.parse(String(options.body));
      return Response.json({ username, accessToken: `access-${username}`, refreshToken: `refresh-${username}` });
    }
    return oldRequest;
  });
  vi.stubGlobal('fetch', fetchMock);
  const onExpired = vi.fn();
  const api = new FinoraApi(onExpired);
  await api.login('first', 'first-password');

  const transaction = api.createTransaction({ accountId: 'old-account', categoryId: 'expense', type: 'EXPENSE', amount: '1', date: '2026-12-11', note: '' }, '08bb5911-34d6-4153-a8f7-cef6f78775b6');
  await api.login('second', 'second-password');
  const rejection = expect(transaction).rejects.toThrow();
  completeOldRequest(Response.json({ id: 'entry' }, { status }));

  await rejection;
  expect(fetchMock.mock.calls.filter(([url]) => url.endsWith('/transactions'))).toHaveLength(1);
  expect(sessionStorage.getItem('finora.refreshToken')).toBe('refresh-second');
  expect(onExpired).not.toHaveBeenCalled();
});

it('reuses the operation key when session refresh retries a create request', async () => {
  const entries: Headers[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, options: RequestInit) => {
    if (url.endsWith('/auth/login')) return Response.json({ username: 'sasha', accessToken: 'original', refreshToken: 'refresh' });
    if (url.endsWith('/auth/refresh')) return Response.json({ username: 'sasha', accessToken: 'renewed', refreshToken: 'new-refresh' });
    entries.push(new Headers(options.headers));
    return entries.length === 1 ? new Response(null, { status: 401 }) : Response.json({ id: 'transfer' }, { status: 201 });
  }));
  const api = new FinoraApi(vi.fn());
  await api.login('sasha', 'password');
  const key = '08bb5911-34d6-4153-a8f7-cef6f78775b6';

  await api.createTransfer({ accountId: 'one', targetAccountId: 'two', amount: '7', targetAmount: '2', fee: '1', date: '2026-12-11', note: '' }, key);

  expect(entries.map(headers => headers.get('Idempotency-Key'))).toEqual([key, key]);
  expect(entries.map(headers => headers.get('Authorization'))).toEqual(['Bearer original', 'Bearer renewed']);
});

it('retains the key after a lost response and a reload, then clears it after success', async () => {
  vi.stubGlobal('crypto', {
    randomUUID: globalThis.crypto.randomUUID.bind(globalThis.crypto),
    subtle: { digest: async () => Uint8Array.of(1, 2, 3).buffer },
  });
  const keys: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, options: RequestInit) => {
    if (url.includes('/auth/')) {
      return Response.json({ username: 'owner', accessToken: 'access', refreshToken: 'refresh' });
    }
    keys.push(new Headers(options.headers).get('Idempotency-Key') ?? '');
    if (keys.length === 1) throw new TypeError('Connection lost');
    return Response.json({ id: 'transfer' }, { status: 201 });
  }));
  const draft = { accountId: 'one', targetAccountId: 'two', amount: '7', targetAmount: '2', fee: '1', date: '2026-12-11', note: 'private note' };
  const original = new FinoraApi(vi.fn());
  await original.login('owner', 'password');
  await expect(original.createTransfer(draft)).rejects.toThrow();

  const reloaded = new FinoraApi(vi.fn());
  await reloaded.restore();
  await reloaded.createTransfer(draft);
  await reloaded.createTransfer(draft);

  expect(keys[0]).toMatch(/^[\da-f-]{36}$/);
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).not.toBe(keys[0]);
});

it('persists savings operation idempotency keys after a lost response', async () => {
  vi.stubGlobal('crypto', {
    randomUUID: globalThis.crypto.randomUUID.bind(globalThis.crypto),
    subtle: { digest: async () => Uint8Array.of(4, 5, 6).buffer },
  });
  const keys: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, options: RequestInit) => {
    if (url.includes('/auth/')) return Response.json({ username: 'owner', accessToken: 'access', refreshToken: 'refresh' });
    keys.push(new Headers(options.headers).get('Idempotency-Key') ?? '');
    if (keys.length === 1) throw new TypeError('Connection lost');
    return Response.json({ id: 'operation', goalId: 'goal' }, { status: 201 });
  }));
  const draft = { accountId: 'one', type: 'DEPOSIT' as const, amount: '10.00', date: '2026-12-11' };
  const original = new FinoraApi(vi.fn());
  await original.login('owner', 'password');
  await expect(original.savingsOperation('goal', draft)).rejects.toThrow();

  const reloaded = new FinoraApi(vi.fn());
  await reloaded.restore();
  await reloaded.savingsOperation('goal', draft);

  expect(keys[0]).toMatch(/^[\da-f-]{36}$/);
  expect(keys[1]).toBe(keys[0]);
});
