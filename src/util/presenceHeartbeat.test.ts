import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

vi.mock('../config', async (importOriginal) => ({
  ...await importOriginal<typeof import('../config')>(),
  PLATFORM_API_KEY_WEBSITE: 'test-key',
}));
vi.mock('./justChatAccess', () => ({ leaveJustChatToGoogle: vi.fn() }));

const SECOND = 1000;
const fetchMock = vi.fn();
let hasFocus = true;

function sentBodies() {
  return fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body));
}

async function start(getId: () => string | undefined) {
  vi.resetModules();
  const { startJustChatPresenceHeartbeat } = await import('./platformUsersApi');
  startJustChatPresenceHeartbeat(getId);
  await vi.advanceTimersByTimeAsync(0);
}

beforeEach(() => {
  vi.useFakeTimers();
  hasFocus = true;
  vi.spyOn(document, 'hasFocus').mockImplementation(() => hasFocus);
  fetchMock.mockReset().mockResolvedValue({ ok: true, status: 200 });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('startJustChatPresenceHeartbeat', () => {
  it('sends at once, then once a minute, with the current state', async () => {
    await start(() => '42');
    expect(sentBodies()).toEqual([{ telegramUserId: '42', status: 'online' }]);

    await vi.advanceTimersByTimeAsync(59 * SECOND);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    hasFocus = false;
    await vi.advanceTimersByTimeAsync(SECOND);
    expect(sentBodies()[1]).toEqual({ telegramUserId: '42', status: 'background' });

    await vi.advanceTimersByTimeAsync(180 * SECOND);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it('reports idle after 5 minutes without input and online again after input', async () => {
    await start(() => '42');
    await vi.advanceTimersByTimeAsync(300 * SECOND);
    expect(sentBodies().at(-1).status).toBe('idle');

    window.dispatchEvent(new Event('keydown'));
    await vi.advanceTimersByTimeAsync(60 * SECOND);
    expect(sentBodies().at(-1).status).toBe('online');
  });

  it('retries a failed heartbeat at the next check', async () => {
    fetchMock.mockRejectedValueOnce(new Error('network'));
    await start(() => '42');
    await vi.advanceTimersByTimeAsync(15 * SECOND);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(45 * SECOND);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not overlap requests', async () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    await start(() => '42');
    await vi.advanceTimersByTimeAsync(30 * SECOND);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('waits for a user id and sends promptly when the user changes', async () => {
    let id: string | undefined;
    await start(() => id);
    expect(fetchMock).not.toHaveBeenCalled();

    id = '1';
    await vi.advanceTimersByTimeAsync(15 * SECOND);
    id = '2';
    await vi.advanceTimersByTimeAsync(15 * SECOND);
    expect(sentBodies().map(({ telegramUserId }) => telegramUserId)).toEqual(['1', '2']);
  });
});
