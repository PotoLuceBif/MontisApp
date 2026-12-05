import { describe, expect, it } from 'vitest';
import { hauteurBarre, intensite, quartsAVenir, resumePluie } from '../src/pluie-heure-calcul.js';

const MAINTENANT = Date.parse('2026-12-04T14:07:00Z');
const reponse = (pluies, neiges = []) => ({
  minutely_15: {
    time: ['2026-12-04T13:45', '2026-12-04T14:00', '2026-12-04T14:15', '2026-12-04T14:30', '2026-12-04T14:45', '2026-12-04T15:00', '2026-12-04T15:15', '2026-12-04T15:30', '2026-12-04T15:45', '2026-12-04T16:00'],
    precipitation: [9, ...pluies],
    snowfall: [0, ...neiges],
  },
});

describe('Pluie dans l’heure', () => {
  it('classe l’intensité d’un quart d’heure', () => {
    expect(intensite(0)).toBe('sec');
    expect(intensite(0.1)).toBe('faible');
    expect(intensite(0.5)).toBe('moderee');
    expect(intensite(2)).toBe('forte');
    expect(intensite(null)).toBe('sec');
  });

  it('garde les huit quarts d’heure à venir, le quart en cours compris', () => {
    const q = quartsAVenir(reponse([0, 0, 0, 0, 0, 0, 0, 0, 0]), MAINTENANT);
    expect(q).toHaveLength(8);
    expect(q[0].debut).toBe(Date.parse('2026-12-04T14:00:00Z'));
    expect(quartsAVenir({}, MAINTENANT)).toEqual([]);
  });

  it('rien en vue', () => {
    expect(resumePluie(quartsAVenir(reponse([0, 0, 0.01, 0, 0, 0, 0, 0, 0]), MAINTENANT))).toEqual({ cle: 'pluie-heure.rien', variables: {} });
  });

  it('il pleut, puis ça s’arrête', () => {
    const r = resumePluie(quartsAVenir(reponse([0.2, 0.6, 0.1, 0, 0, 0, 0, 0, 0]), MAINTENANT));
    expect(r.cle).toBe('pluie-heure.jusqua');
    expect(r.variables).toMatchObject({ sorte: 'pluie', intensite: 'moderee', heure: Date.parse('2026-12-04T14:45:00Z') });
  });

  it('il pleut pour au moins deux heures', () => {
    expect(resumePluie(quartsAVenir(reponse([0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1]), MAINTENANT)).cle).toBe('pluie-heure.continue');
  });

  it('sec, puis de la neige', () => {
    const r = resumePluie(quartsAVenir(reponse([0, 0, 0, 0.3, 0.3, 0, 0, 0, 0], [0, 0, 0, 0.4, 0.4, 0, 0, 0, 0]), MAINTENANT));
    expect(r).toEqual({ cle: 'pluie-heure.puis', variables: { heure: Date.parse('2026-12-04T14:45:00Z'), sorte: 'neige', intensite: 'moderee' } });
  });

  it('barres : une pluie faible reste visible', () => {
    expect(hauteurBarre(0)).toBe(0);
    expect(hauteurBarre(0.1)).toBeGreaterThan(0.25);
    expect(hauteurBarre(5)).toBe(1);
  });
});
