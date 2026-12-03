import { describe, expect, it } from 'vitest';
import {
  partiesPrincipales, dessinSilhouette, paysAutour, questionsSurface, ordreSurface, deplacerSurSphere, distanceKm,
} from '../src/jeu-calcul.js';

const carre = (lng, lat, c) => [[[lng, lat], [lng + c, lat], [lng + c, lat + c], [lng, lat + c], [lng, lat]]];
const premierPoint = (chemin) => chemin.slice(1).split('L')[0].split(' ').map(Number);

describe('Forme : parties reconnaissables', () => {
  it('écarte une île lointaine, garde une île proche', () => {
    const france = [carre(0, 44, 6), carre(8, 43, 1), carre(-53, 3, 2)]; // continent, Corse, Guyane
    const parties = partiesPrincipales('FR', france);
    expect(parties).toHaveLength(2);
    expect(parties[1][0][0]).toEqual([8, 43]);
  });
  it('un archipel garde tout', () => {
    expect(partiesPrincipales('ID', [carre(95, 0, 5), carre(135, -5, 5)])).toHaveLength(2);
  });
});

describe('Forme : silhouette', () => {
  it('cadre carré, chemin fermé, nord en haut', () => {
    const s = dessinSilhouette([carre(0, 0, 2)]);
    const [x, y, l, h] = s.vue.split(' ').map(Number);
    expect(l).toBeCloseTo(h);
    expect(l).toBeGreaterThan(222); // 2° ≈ 222 km, plus la marge
    expect(x).toBeCloseTo(-l / 2, 0);
    expect(y).toBeCloseTo(-h / 2, 0);
    expect(s.chemin.startsWith('M')).toBe(true);
    expect(s.chemin.endsWith('Z')).toBe(true);
    // Le coin sud-ouest est en bas à gauche (y vers le bas)
    const [x0, y0] = premierPoint(s.chemin);
    expect(x0).toBeLessThan(0);
    expect(y0).toBeGreaterThan(0);
  });
  it('même échelle : un cadre imposé, la taille du pays seul rendue', () => {
    const petit = dessinSilhouette([carre(0, 0, 1)]);
    const grand = dessinSilhouette([carre(0, 0, 4)]);
    expect(grand.cote).toBeGreaterThan(3.5 * petit.cote);
    const meme = dessinSilhouette([carre(0, 0, 1)], { cote: grand.cote });
    expect(Number(meme.vue.split(' ')[2])).toBeCloseTo(grand.cote, 0);
    expect(meme.cote).toBeCloseTo(petit.cote);
  });
  it("tournée d'un demi-tour, le sud-ouest passe en haut à droite", () => {
    const [x0, y0] = premierPoint(dessinSilhouette([carre(0, 0, 2)], { angle: 180 }).chemin);
    expect(x0).toBeGreaterThan(0);
    expect(y0).toBeLessThan(0);
  });
  it("à cheval sur l'antiméridien, reste d'un tenant", () => {
    const s = dessinSilhouette([[[[179, 0], [-179, 0], [-179, 2], [179, 2], [179, 0]]]]);
    expect(Number(s.vue.split(' ')[2])).toBeLessThan(300);
  });
  it('le recul agrandit le cadre, les voisins sont dessinés', () => {
    const seul = dessinSilhouette([carre(0, 0, 2)]);
    const avec = dessinSilhouette([carre(0, 0, 2)], { voisins: [carre(2, 0, 2)], recul: 2.5 });
    expect(Number(avec.vue.split(' ')[2])).toBeCloseTo(Number(seul.vue.split(' ')[2]) * 2.5, 0);
    expect(avec.voisins).toHaveLength(1);
  });
});

describe('Forme : indice des voisins', () => {
  it("trouve les pays dont l'emprise touche", () => {
    const pays = [
      { code: 'A', emprise: [0, 0, 2, 2] },
      { code: 'B', emprise: [2, 0, 4, 2] },
      { code: 'C', emprise: [20, 20, 22, 22] },
    ];
    expect(paysAutour('A', pays)).toEqual(['B']);
  });
});

describe('Surface : questions', () => {
  const pays = [1, 1.05, 1.5, 2, 3, 5, 9, 14, 30, 50, 80, 200].map((s, i) => ({ code: `P${i}`, superficie: s * 1000 }));
  const s = (c) => pays.find((p) => p.code === c).superficie;
  const alea = () => {
    let x = 7;
    return () => {
      x = (x * 16807) % 2147483647;
      return x / 2147483647;
    };
  };
  it('paires : ni trop proches ni trop loin, chaque pays une fois', () => {
    const qs = questionsSurface(pays, 10, { aleatoire: alea() });
    expect(qs.length).toBeGreaterThan(2);
    const vus = qs.flat();
    expect(new Set(vus).size).toBe(vus.length);
    for (const [a, b] of qs) {
      const r = Math.max(s(a), s(b)) / Math.min(s(a), s(b));
      expect(r).toBeGreaterThanOrEqual(1.12);
      expect(r).toBeLessThanOrEqual(4);
    }
  });
  it('par cinq, rangés du plus petit au plus grand, sans ex æquo', () => {
    const qs = questionsSurface(pays, 2, { taille: 5, aleatoire: alea() });
    expect(qs.length).toBeGreaterThan(0);
    const ordre = ordreSurface(qs[0], s);
    for (let i = 1; i < ordre.length; i += 1) expect(s(ordre[i]) / s(ordre[i - 1])).toBeGreaterThanOrEqual(1.12);
  });
});

describe('Surface : déplacer sur la sphère', () => {
  it('le point de départ arrive sur la cible et les côtés gardent leur longueur', () => {
    const forme = [carre(-40, 70, 4)];
    const de = [-38, 72];
    const vers = [3, 28];
    const anneau = deplacerSurSphere(forme, de, vers)[0][0];
    const avant = forme[0][0];
    for (let i = 0; i < 4; i += 1) {
      expect(distanceKm(anneau[i], anneau[i + 1])).toBeCloseTo(distanceKm(avant[i], avant[i + 1]), 0);
    }
    const [[[centre]]] = deplacerSurSphere([[[de, de, de, de]]], de, vers);
    expect(centre[0]).toBeCloseTo(3, 5);
    expect(centre[1]).toBeCloseTo(28, 5);
  });
});
