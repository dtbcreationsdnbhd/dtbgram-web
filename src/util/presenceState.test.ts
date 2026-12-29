import { describe, expect, it } from 'vitest';

import { getPresenceState, IDLE_AFTER_MS } from './presenceState';

const NOW = 1_000_000_000;
const active = {
  isVisible: true, hasFocus: true, lastInputAt: NOW, now: NOW,
};

describe('getPresenceState', () => {
  it('is online when visible, focused and used in the last 5 minutes', () => {
    expect(getPresenceState(active)).toBe('online');
    expect(getPresenceState({ ...active, lastInputAt: NOW - IDLE_AFTER_MS + 1 })).toBe('online');
  });

  it('is idle after 5 minutes without input', () => {
    expect(getPresenceState({ ...active, lastInputAt: NOW - IDLE_AFTER_MS })).toBe('idle');
  });

  it('is background when hidden or blurred, even with recent input', () => {
    expect(getPresenceState({ ...active, isVisible: false })).toBe('background');
    expect(getPresenceState({ ...active, hasFocus: false })).toBe('background');
  });

  it('is background rather than idle when hidden without input', () => {
    expect(getPresenceState({ ...active, isVisible: false, lastInputAt: 0 })).toBe('background');
  });
});
