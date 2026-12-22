import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';

const calls = vi.hoisted(() => ({
  maps: [] as { fitBounds: ReturnType<typeof vi.fn>; setView: ReturnType<typeof vi.fn>; remove: ReturnType<typeof vi.fn> }[],
  markers: [] as { title: string; at: unknown; setLatLng: ReturnType<typeof vi.fn> }[],
  lines: [] as { path: unknown; style: unknown; setLatLngs: ReturnType<typeof vi.fn>; setStyle: ReturnType<typeof vi.fn> }[],
}));

vi.mock('leaflet', () => {
  const chain = <T extends object>(o: T) => o;
  const L = {
    divIcon: (o: unknown) => o,
    map: () => {
      const map = { fitBounds: vi.fn(), setView: vi.fn(), remove: vi.fn() };
      calls.maps.push(map);
      return map;
    },
    tileLayer: () => ({ addTo: vi.fn() }),
    latLngBounds: (pts: unknown) => pts,
    marker: (at: unknown, opts: { title: string }) => {
      const m = { title: opts.title, at, setLatLng: vi.fn(), addTo: vi.fn(() => m) };
      calls.markers.push(m);
      return chain(m);
    },
    polyline: (path: unknown, style: unknown) => {
      const line = {
        path,
        style,
        setLatLngs: vi.fn(() => line),
        setStyle: vi.fn(() => line),
        addTo: vi.fn(() => line),
      };
      calls.lines.push(line);
      return line;
    },
  };
  return { default: L };
});

import { LiveMap } from './LiveMap';

const restaurant = { lat: 45.7, lng: 4.8 };
const customer = { lat: 45.8, lng: 4.9 };

beforeEach(() => {
  calls.maps.length = 0;
  calls.markers.length = 0;
  calls.lines.length = 0;
});

describe('LiveMap', () => {
  it('place le restaurant et le client puis cadre la carte', () => {
    const { getByRole } = render(<LiveMap restaurant={restaurant} customer={customer} />);
    expect(getByRole('img', { name: 'Carte de la livraison' })).toBeTruthy();
    expect(calls.markers.map((m) => m.title)).toEqual(['Restaurant', 'Adresse de livraison']);
    expect(calls.maps[0].fitBounds).toHaveBeenCalledTimes(1);
    expect(calls.lines).toHaveLength(0);
  });

  it('centre sur Paris quand aucune coordonnée n\'est valide', () => {
    render(<LiveMap restaurant={{ lat: 0, lng: 0 }} customer={{ lat: Number.NaN, lng: 1 }} />);
    expect(calls.markers).toHaveLength(0);
    expect(calls.maps[0].setView).toHaveBeenCalledWith([48.8566, 2.3522], 12);
  });

  it('trace une ligne pointillée vers la destination faute d\'itinéraire', () => {
    render(<LiveMap restaurant={restaurant} customer={customer} courier={{ lat: 45.75, lng: 4.85 }} towards="restaurant" />);
    expect(calls.markers.map((m) => m.title)).toContain('Livreur');
    expect(calls.lines[0].path).toEqual([
      [45.75, 4.85],
      [45.7, 4.8],
    ]);
    expect(calls.lines[0].style).toMatchObject({ dashArray: '6 8' });
  });

  it('suit l\'itinéraire routier à partir du point le plus proche du livreur', () => {
    const route: [number, number][] = [
      [45.7, 4.8],
      [45.72, 4.82],
      [45.76, 4.86],
      [45.8, 4.9],
    ];
    render(<LiveMap restaurant={restaurant} customer={customer} courier={{ lat: 45.761, lng: 4.861 }} route={route} />);
    expect(calls.lines[0].path).toEqual([[45.761, 4.861], [45.76, 4.86], [45.8, 4.9]]);
    expect(calls.lines[0].style).toMatchObject({ weight: 5 });
  });

  it('déplace le livreur sans recréer la carte quand sa position change', () => {
    const { rerender } = render(<LiveMap restaurant={restaurant} customer={customer} courier={{ lat: 45.75, lng: 4.85 }} />);
    rerender(<LiveMap restaurant={restaurant} customer={customer} courier={{ lat: 45.76, lng: 4.86 }} />);
    const courier = calls.markers.find((m) => m.title === 'Livreur');
    expect(calls.maps).toHaveLength(1);
    expect(courier?.setLatLng).toHaveBeenCalledWith([45.76, 4.86]);
    expect(calls.lines[0].setLatLngs).toHaveBeenCalledTimes(1);
    expect(calls.maps[0].fitBounds).toHaveBeenCalledTimes(2);
  });

  it('détruit la carte au démontage', () => {
    const { unmount } = render(<LiveMap restaurant={restaurant} customer={customer} />);
    unmount();
    expect(calls.maps[0].remove).toHaveBeenCalledTimes(1);
  });
});
