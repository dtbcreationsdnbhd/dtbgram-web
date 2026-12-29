import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import MemorySession from '../sessions/Memory';
import TelegramClient from './TelegramClient';

const PING_INTERVAL = 3000;
const PING_FAILURE_TIME = 16000; // 3 attempts, 5 seconds each, with short pauses
const NEW_DC_ID = 4;

function createSender(send: () => Promise<unknown> = () => Promise.resolve()) {
  return {
    isReconnecting: false,
    authKey: { setKey: vi.fn() },
    send: vi.fn(send),
    reconnect: vi.fn(),
    disconnect: vi.fn(),
    destroy: vi.fn(),
  };
}

type Sender = ReturnType<typeof createSender>;

function setup(oldSender: Sender, newSender: Sender) {
  const client = new TelegramClient(new MemorySession(), 1, 'hash') as any;
  client._sender = oldSender;
  client.connect = () => {
    client._sender = newSender;
    client._isSwitchingDc = false;
    return Promise.resolve();
  };

  void client._updateLoop();

  return client;
}

describe('TelegramClient keep-alive', () => {
  let client: any;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    client.destroy();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('should ping the new connection after a DC switch', async () => {
    const oldSender = createSender();
    const newSender = createSender();
    client = setup(oldSender, newSender);

    await vi.advanceTimersByTimeAsync(PING_INTERVAL);
    expect(oldSender.send).toHaveBeenCalledTimes(1);

    await client._switchDC(NEW_DC_ID);
    await vi.advanceTimersByTimeAsync(PING_INTERVAL * 2);

    expect(newSender.send).toHaveBeenCalledTimes(2);
    expect(oldSender.send).toHaveBeenCalledTimes(1);
  });

  it('should reconnect the new connection when it stops answering', async () => {
    const newSender = createSender(() => new Promise(() => {}));
    client = setup(createSender(), newSender);

    await client._switchDC(NEW_DC_ID);
    await vi.advanceTimersByTimeAsync(PING_INTERVAL + PING_FAILURE_TIME);

    expect(newSender.reconnect).toHaveBeenCalledTimes(1);
  });

  it('should not reconnect the new connection because of a ping sent to the old one', async () => {
    const oldSender = createSender(() => new Promise(() => {}));
    const newSender = createSender();
    client = setup(oldSender, newSender);

    await vi.advanceTimersByTimeAsync(PING_INTERVAL);
    await client._switchDC(NEW_DC_ID);
    await vi.advanceTimersByTimeAsync(PING_FAILURE_TIME + PING_INTERVAL);

    expect(oldSender.reconnect).not.toHaveBeenCalled();
    expect(newSender.reconnect).not.toHaveBeenCalled();
    expect(newSender.send).toHaveBeenCalled();
  });
});
