// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWelcomeStore } from './welcomeStore';

const reducedMotion = (matches: boolean) =>
  vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches }));

describe('welcomeStore', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useWelcomeStore.setState({ phase: 'idle' });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('covers the screen, navigates underneath, then fades away', () => {
    reducedMotion(false);
    const go = vi.fn();

    useWelcomeStore.getState().play(go);
    expect(useWelcomeStore.getState().phase).toBe('in');
    expect(go).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1000);
    expect(go).toHaveBeenCalledTimes(1);
    expect(useWelcomeStore.getState().phase).toBe('in');

    vi.advanceTimersByTime(350);
    expect(useWelcomeStore.getState().phase).toBe('out');

    vi.advanceTimersByTime(550);
    expect(useWelcomeStore.getState().phase).toBe('idle');
  });

  it('navigates at once, with no animation, for people who ask for reduced motion', () => {
    reducedMotion(true);
    const go = vi.fn();
    useWelcomeStore.getState().play(go);
    expect(go).toHaveBeenCalledTimes(1);
    expect(useWelcomeStore.getState().phase).toBe('idle');
  });

  it('a second request while one is playing does not navigate twice', () => {
    reducedMotion(false);
    const first = vi.fn();
    const second = vi.fn();
    useWelcomeStore.getState().play(first);
    useWelcomeStore.getState().play(second);
    vi.advanceTimersByTime(5000);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
  });
});
