import { describe, expect, it } from 'vitest';
import {
  centresPression, champLisse, couleurPression, decoderPression, encoderPressions, isobares, pressionAu, reduireGrille,
} from '../src/pression-calcul.js';

// Grille de 1° de 60° W à 60° E, de 70° N à 10° N : une dépression creusée (980 hPa) sur 20° W 50° N et un
// anticyclone (1 040 hPa) sur 20° E 40° N, autour d'un fond à 1 013 hPa
function situation() {
  const grille = { ni: 121, nj: 61, lat1: 70, lon1: -60, lat2: 10, lon2: 60 };
  const pascals = new Float32Array(grille.ni * grille.nj);
  for (let j = 0; j < grille.nj; j += 1) {
    for (let i = 0; i < grille.ni; i += 1) {
      const lat = 70 - j;
      const lng = -60 + i;
      const d1 = ((lng + 20) ** 2 + (lat - 50) ** 2) / 120;
      const d2 = ((lng - 20) ** 2 + (lat - 40) ** 2) / 150;
      pascals[j * grille.ni + i] = (1013 - 33 * Math.exp(-d1) + 27 * Math.exp(-d2)) * 100;
    }
  }
  return { grille, codes: encoderPressions(pascals) };
}

describe('Carte de pression', () => {
  it('code la pression sur un octet, à la demi-hectopascal', () => {
    const codes = encoderPressions([101325, 98000, 104550, NaN]);
    expect(decoderPression(codes[0])).toBeCloseTo(1013.5, 1);
    expect(decoderPression(codes[1])).toBe(980);
    expect(decoderPression(codes[2])).toBeCloseTo(1045.5, 1);
    expect(decoderPression(codes[3])).toBeNull();
  });

  it('réduit la grille de 0,25° à 0,5°', () => {
    const grille = { ni: 1440, nj: 721, lat1: 90, lon1: 0, lat2: -90, lon2: 359.75 };
    const valeurs = new Float32Array(1440 * 721).map((_, k) => k);
    const r = reduireGrille(grille, valeurs, 2);
    expect(r.grille).toMatchObject({ ni: 720, nj: 361, lat1: 90, lat2: -90, lon2: 359.5 });
    expect(r.valeurs[1]).toBe(2);
    expect(r.valeurs[720]).toBe(2 * 1440);
  });

  it('lit la pression en un point, lissée entre les mailles', () => {
    const { grille, codes } = situation();
    expect(pressionAu(grille, codes, -20, 50)).toBeCloseTo(980, 0);
    expect(pressionAu(grille, codes, 20, 40)).toBeCloseTo(1040, 0);
    expect(pressionAu(grille, codes, 100, 40)).toBeNull();
  });

  it('bleu pour les dépressions, rouge pour les anticyclones', () => {
    const [r1, , b1] = couleurPression(985);
    const [r2, , b2] = couleurPression(1035);
    expect(b1).toBeGreaterThan(r1);
    expect(r2).toBeGreaterThan(b2);
    expect(couleurPression(NaN)).toBeNull();
  });

  it('trace les isobares tous les 4 hPa, autour de chaque centre', () => {
    const { grille, codes } = situation();
    const lignes = isobares(grille, champLisse(grille, codes));
    const niveaux = [...new Set(lignes.map((l) => l.hpa))];
    expect(niveaux.every((n) => n % 4 === 0)).toBe(true);
    expect(niveaux).toContain(984);
    expect(niveaux).toContain(1036);
    // L'isobare 996 entoure la dépression : une boucle fermée autour de 20° W 50° N
    const boucle = lignes.find((l) => l.hpa === 996);
    const [premier, dernier] = [boucle.coordonnees[0], boucle.coordonnees[boucle.coordonnees.length - 1]];
    expect(Math.hypot(premier[0] - dernier[0], premier[1] - dernier[1])).toBeLessThan(1.5);
    const lngs = boucle.coordonnees.map(([lng]) => lng);
    expect(Math.min(...lngs)).toBeLessThan(-20);
    expect(Math.max(...lngs)).toBeGreaterThan(-20);
  });

  it('marque le centre de la dépression (D) et de l’anticyclone (A)', () => {
    const { grille, codes } = situation();
    const centres = centresPression(grille, champLisse(grille, codes));
    const d = centres.filter((c) => c.type === 'D');
    const a = centres.filter((c) => c.type === 'A');
    expect(d).toHaveLength(1);
    expect(a).toHaveLength(1);
    expect(d[0].lng).toBeCloseTo(-20, 0);
    expect(d[0].lat).toBeCloseTo(50, 0);
    expect(a[0].lng).toBeCloseTo(20, 0);
    expect(a[0].hpa).toBeGreaterThan(1030);
  });

  it('pas de centre dans un marais barométrique', () => {
    const grille = { ni: 61, nj: 41, lat1: 60, lon1: -30, lat2: 20, lon2: 30 };
    const pascals = new Float32Array(61 * 41).map((_, k) => 101300 + Math.sin(k * 0.7) * 40);
    expect(centresPression(grille, champLisse(grille, encoderPressions(pascals)))).toEqual([]);
  });
});
