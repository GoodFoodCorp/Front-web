import { afterEach, describe, expect, it, vi } from 'vitest';
import { reservationSlotGroups } from './reservationSlots';
import { toISODate } from './date';

afterEach(() => vi.useRealTimers());

const times = (iso: string) => reservationSlotGroups(iso).map((g) => g.slots);

describe('reservationSlotGroups', () => {
  it('offers lunch and dinner every half hour, ends included', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 10, 9, 0)); // 10 Oct 2026, 09:00

    const [lunch, dinner] = reservationSlotGroups('2026-10-20');

    expect(reservationSlotGroups('2026-10-20').map((g) => g.label)).toEqual(['Déjeuner', 'Dîner']);
    expect(lunch.slots).toEqual(['12:00', '12:30', '13:00', '13:30', '14:00']);
    expect(dinner.slots).toEqual(['19:00', '19:30', '20:00', '20:30', '21:00', '21:30', '22:00', '22:30']);
  });

  it('matches the slots the reservation service accepts (12:00-14:00 and 19:00-22:30)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 10, 9, 0));
    const all = times('2026-10-20').flat();
    expect(all[0]).toBe('12:00');
    expect(all.at(-1)).toBe('22:30');
    expect(all.every((t) => t.endsWith(':00') || t.endsWith(':30'))).toBe(true);
  });

  it('hides the slots already past when booking for today', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 10, 13, 15));

    const [lunch, dinner] = times(toISODate(new Date()));

    expect(lunch).toEqual(['13:30', '14:00']);
    expect(dinner).toHaveLength(8);
  });

  it('a slot starting right now is already past', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 10, 19, 0));
    expect(times(toISODate(new Date()))[1][0]).toBe('19:30');
  });

  it('late in the evening nothing is left for today, but tomorrow is complete', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 10, 23, 0));
    expect(times('2026-10-10').flat()).toEqual([]);
    expect(times('2026-10-11').flat()).toHaveLength(13);
  });
});
