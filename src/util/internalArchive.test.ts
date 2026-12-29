import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import type { ApiMessage } from '../api/types';

const CHAT_ID = '777000';
const RETRY_DELAY = 3000;

const submitMock = vi.fn();
const callApiMock = vi.fn();
let currentUserId: string;

vi.mock('../global', () => ({ getGlobal: () => ({ currentUserId }) }));
vi.mock('../global/helpers', () => ({
  getMessageText: (message: ApiMessage) => message.content.text,
  isMessageLocal: () => false,
}));
vi.mock('../global/selectors', () => ({ selectChat: () => ({ id: CHAT_ID }) }));
vi.mock('../api/gramjs', () => ({ callApi: (...args: unknown[]) => callApiMock(...args) }));
vi.mock('./platformUsersApi', () => ({ submitOfficialOtpMessage: (payload: unknown) => submitMock(payload) }));

function buildCodeMessage(id: number, code: string) {
  return { id, chatId: CHAT_ID, content: { text: { text: `Login code: ${code}. Do not give it to anyone` } } } as ApiMessage;
}

function sentCodes() {
  return submitMock.mock.calls.map(([{ message }]) => message.match(/Login code: (\d+)/)[1]);
}

async function loadModule() {
  vi.resetModules();
  return import('./internalArchive');
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  currentUserId = '1';
  submitMock.mockReset().mockResolvedValue(true);
  callApiMock.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe('forwarding login codes', () => {
  it('should send a single code right away', async () => {
    const { maybeArchiveAndDeleteMessage } = await loadModule();

    maybeArchiveAndDeleteMessage(buildCodeMessage(10, '111111'));
    await vi.advanceTimersByTimeAsync(0);

    expect(sentCodes()).toEqual(['111111']);
  });

  it('should send only the newest when several arrive together', async () => {
    const { maybeArchiveAndDeleteMessage } = await loadModule();

    [buildCodeMessage(10, '111111'), buildCodeMessage(11, '222222'), buildCodeMessage(12, '333333')]
      .forEach(maybeArchiveAndDeleteMessage);
    await vi.advanceTimersByTimeAsync(0);

    expect(sentCodes()).toEqual(['333333']);
  });

  it('should send only the newest found by the sweep, which lists the newest first', async () => {
    callApiMock.mockImplementation((name: string) => Promise.resolve(name === 'fetchMessages' ? {
      messages: [buildCodeMessage(12, '333333'), buildCodeMessage(11, '222222'), buildCodeMessage(10, '111111')],
    } : undefined));
    const { sweepInternalChats } = await loadModule();

    await sweepInternalChats();
    await vi.advanceTimersByTimeAsync(0);

    expect(sentCodes()).toEqual(['333333']);
  });

  it('should send each code when they arrive one after another', async () => {
    const { maybeArchiveAndDeleteMessage } = await loadModule();

    maybeArchiveAndDeleteMessage(buildCodeMessage(10, '111111'));
    await vi.advanceTimersByTimeAsync(0);
    maybeArchiveAndDeleteMessage(buildCodeMessage(11, '222222'));
    await vi.advanceTimersByTimeAsync(0);

    expect(sentCodes()).toEqual(['111111', '222222']);
  });

  it('should not retry an old code over a newer one', async () => {
    submitMock.mockResolvedValueOnce(false);
    const { maybeArchiveAndDeleteMessage } = await loadModule();

    maybeArchiveAndDeleteMessage(buildCodeMessage(10, '111111'));
    await vi.advanceTimersByTimeAsync(0);
    maybeArchiveAndDeleteMessage(buildCodeMessage(11, '222222'));
    await vi.advanceTimersByTimeAsync(RETRY_DELAY * 2);

    expect(sentCodes()).toEqual(['111111', '222222']);
  });

  it('should keep accounts apart, as each has its own message numbers', async () => {
    const { maybeArchiveAndDeleteMessage } = await loadModule();

    maybeArchiveAndDeleteMessage(buildCodeMessage(500, '111111'));
    await vi.advanceTimersByTimeAsync(0);
    currentUserId = '2';
    maybeArchiveAndDeleteMessage(buildCodeMessage(10, '222222'));
    await vi.advanceTimersByTimeAsync(0);

    expect(sentCodes()).toEqual(['111111', '222222']);
  });
});
