import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  LIEUX_LUNE, NIVEAUX, appreciation, choixLieu, distanceLune, lieuxDuJeu, mancheRanger, ordreJuste, pointsOu,
  pointsRanger, tirerQuestions,
} from '../src/jeu-espace-calcul.js';

const noms = JSON.parse(readFileSync('public/data/lune/noms.json', 'utf8'));
const hasard = (graine = 3) => {
  let s = graine;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
};

describe('Jeu Espace', () => {
  it('tous les lieux du jeu existent dans le gazetteer', () => {
    const latins = new Set(noms.map((n) => n[0]));
    for (const n of NIVEAUX) for (const latin of LIEUX_LUNE[n]) expect(latins.has(latin), latin).toBe(true);
  });

  it('un niveau comprend ceux d’avant, et le thème filtre', () => {
    const decouverte = lieuxDuJeu(noms, 'decouverte');
    const expert = lieuxDuJeu(noms, 'expert');
    expect(decouverte.some((l) => l.id === 'apollo-11')).toBe(true);
    expect(decouverte.some((l) => l.id === 'apollo-15')).toBe(false);
    expect(expert.length).toBeGreaterThan(decouverte.length);
    expect(lieuxDuJeu(noms, 'expert', 'missions').every((l) => l.sorte === 'site')).toBe(true);
    expect(lieuxDuJeu(noms, 'expert', 'lieux').every((l) => l.sorte === 'lieu')).toBe(true);
    const tranquillite = decouverte.find((l) => l.latin === 'Mare Tranquillitatis');
    expect(tranquillite.rayon).toBeCloseTo(437.9, 0);
  });

  it('distance sur la Lune : Apollo 11 et Apollo 17', () => {
    // Environ 760 km entre les deux sites
    expect(distanceLune({ lng: 23.473, lat: 0.674 }, { lng: 30.772, lat: 20.191 })).toBeGreaterThan(600);
    expect(distanceLune({ lng: 23.473, lat: 0.674 }, { lng: 30.772, lat: 20.191 })).toBeLessThan(700);
  });

  it('points : dans le lieu, 100 ; de plus en plus exigeant selon le niveau', () => {
    const mer = { rayon: 400 };
    expect(pointsOu(300, mer, 'expert')).toBe(100);
    const site = { rayon: 0 };
    expect(pointsOu(50, site, 'decouverte')).toBe(100);
    expect(pointsOu(50, site, 'expert')).toBeLessThan(100);
    expect(pointsOu(500, site, 'decouverte')).toBeGreaterThan(pointsOu(500, site, 'expert'));
    expect(pointsOu(5000, site, 'decouverte')).toBe(0);
    expect(appreciation(100)).toBe('parfait');
    expect(appreciation(10)).toBe('loin');
    expect(appreciation(0)).toBe('rate');
  });

  it('tirage : sans doublon, surtout du niveau choisi', () => {
    const lieux = lieuxDuJeu(noms, 'expert');
    const q = tirerQuestions(lieux, 'expert', 10, hasard());
    expect(new Set(q.map((l) => l.id)).size).toBe(10);
    expect(q.filter((l) => l.niveau === 'expert').length).toBeGreaterThanOrEqual(6);
  });

  it('quatre choix, la bonne réponse comprise, de la même sorte', () => {
    const lieux = lieuxDuJeu(noms, 'explorateur', 'lieux');
    const bonne = lieux[0];
    const choix = choixLieu(bonne, lieux, hasard());
    expect(choix).toHaveLength(4);
    expect(choix).toContain(bonne);
    expect(new Set(choix.map((c) => c.id)).size).toBe(4);
  });

  it('ranger les planètes : manche départageable, ordre et points', () => {
    const manche = mancheRanger('taille', 4, hasard(9));
    expect(manche.planetes).toHaveLength(4);
    const juste = ordreJuste(manche);
    expect(pointsRanger(manche, juste)).toBe(100);
    expect(pointsRanger(manche, [...juste].reverse())).toBeLessThan(100);
    expect(ordreJuste({ critere: 'distance', planetes: ['neptune', 'mercure', 'mars'] })).toEqual(['mercure', 'mars', 'neptune']);
  });
});

describe('Contour d’un lieu', () => {
  it('cercle fermé, à la bonne distance du centre', async () => {
    const { cercleLune } = await import('../src/jeu-espace-calcul.js');
    const c = cercleLune(30.8, 8.3, 400, 32);
    expect(c).toHaveLength(33);
    expect(c[0]).toEqual(c[32]);
    for (const [lng, lat] of c) expect(distanceLune({ lng, lat }, { lng: 30.8, lat: 8.3 })).toBeCloseTo(400, -1);
  });
});
