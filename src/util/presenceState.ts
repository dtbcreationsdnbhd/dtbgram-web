export type PresenceState = 'online' | 'idle' | 'background';

export const IDLE_AFTER_MS = 5 * 60 * 1000;

const INPUT_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;

let lastInputAt = Date.now();
let isTracking = false;

export function getPresenceState({
  isVisible, hasFocus, lastInputAt: inputAt, now,
}: {
  isVisible: boolean;
  hasFocus: boolean;
  lastInputAt: number;
  now: number;
}): PresenceState {
  if (!isVisible || !hasFocus) {
    return 'background';
  }
  return now - inputAt >= IDLE_AFTER_MS ? 'idle' : 'online';
}

export function getCurrentPresenceState(): PresenceState {
  return getPresenceState({
    isVisible: document.visibilityState === 'visible',
    // Read directly: window `blur` also fires when focus moves into an embedded frame
    hasFocus: document.hasFocus(),
    lastInputAt,
    now: Date.now(),
  });
}

export function startPresenceTracking() {
  if (isTracking) {
    return;
  }
  isTracking = true;

  const handleInput = () => {
    lastInputAt = Date.now();
  };

  handleInput();
  INPUT_EVENTS.forEach((eventName) => {
    window.addEventListener(eventName, handleInput, { capture: true, passive: true });
  });

  // Coming back to JustChat counts as using it
  window.addEventListener('focus', handleInput);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      handleInput();
    }
  });
}
