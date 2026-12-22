import { describe, expect, it } from 'vitest';
import { categoryPhoto, dishPhoto, HERO_PHOTO, restaurantPhoto } from './images';

describe('photo mapping', () => {
  it('prefers the photo of a named dish, then its category, then a default', () => {
    const named = dishPhoto('Burger Classique', 'Burgers');
    expect(named).not.toBe(categoryPhoto('Burgers'));
    expect(dishPhoto('Burger inconnu', 'Burgers')).toBe(categoryPhoto('Burgers'));
    const fallback = dishPhoto('Mystère');
    expect(fallback).toBe(dishPhoto('Autre', 'Catégorie inconnue'));
    expect(fallback).toBe(categoryPhoto('Catégorie inconnue'));
  });

  it('serves HTTPS images sized for the use', () => {
    expect(dishPhoto('Burger Classique')).toMatch(/^https:\/\/images\.unsplash\.com\/.*w=800/);
    expect(HERO_PHOTO).toContain('w=1600');
  });

  it('cycles restaurant photos by index, never failing on a large one', () => {
    expect(restaurantPhoto(0)).toBe(restaurantPhoto(6));
    expect(restaurantPhoto(1)).not.toBe(restaurantPhoto(0));
    expect(restaurantPhoto(1234)).toMatch(/^https:/);
  });
});
