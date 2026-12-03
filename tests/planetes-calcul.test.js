import { describe, expect, it } from 'vitest';
import { PLANETES, planeteSous, planeteVue, planetesVues, positionHeliocentrique } from '../src/planetes-calcul.js';

const J2000 = new Date(Date.UTC(2000, 0, 1, 12));
const ecartAngle = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

describe('planètes du système solaire', () => {
  it('place la Terre à environ 1 ua du soleil, toute l’année', () => {
    for (let mois = 0; mois < 12; mois += 1) {
      const t = positionHeliocentrique('terre', new Date(Date.UTC(2026, mois, 15)));
      expect(Math.hypot(t.x, t.y, t.z)).toBeGreaterThan(0.98);
      expect(Math.hypot(t.x, t.y, t.z)).toBeLessThan(1.02);
    }
  });

  it('retrouve Jupiter et Saturne au 1er janvier 2000 (éphémérides publiées)', () => {
    const jupiter = planeteVue('jupiter', J2000);
    expect(ecartAngle(jupiter.ra, 24.4)).toBeLessThan(5); // 1 h 38 min
    expect(Math.abs(jupiter.dec - 8.8)).toBeLessThan(3);
    const saturne = planeteVue('saturne', J2000);
    expect(ecartAngle(saturne.ra, 38.6)).toBeLessThan(5); // 2 h 34 min
    expect(Math.abs(saturne.dec - 12.6)).toBeLessThan(3);
  });

  it('garde Mercure et Vénus près du soleil (plus grande élongation)', () => {
    for (let jour = 0; jour < 600; jour += 7) {
      const date = new Date(Date.UTC(2026, 0, 1 + jour));
      // Direction du soleil vue de la Terre : l'opposé de la Terre vue du soleil
      const t = positionHeliocentrique('terre', date);
      const raSoleil = ((Math.atan2(-t.y * Math.cos(23.44 * Math.PI / 180) + t.z * Math.sin(23.44 * Math.PI / 180), -t.x) * 180) / Math.PI + 360) % 360;
      expect(ecartAngle(planeteVue('mercure', date).ra, raSoleil)).toBeLessThan(32);
      expect(ecartAngle(planeteVue('venus', date).ra, raSoleil)).toBeLessThan(52);
    }
  });

  it('donne des distances et une part éclairée plausibles', () => {
    const vues = planetesVues(new Date(Date.UTC(2026, 10, 29)));
    expect(vues.map((v) => v.id)).toEqual(PLANETES.map((p) => p.id));
    const mars = vues.find((v) => v.id === 'mars');
    expect(mars.distance).toBeGreaterThan(0.37);
    expect(mars.distance).toBeLessThan(2.7);
    const neptune = vues.find((v) => v.id === 'neptune');
    expect(neptune.distance).toBeGreaterThan(28.8);
    expect(neptune.distance).toBeLessThan(31.4);
    for (const v of vues) {
      expect(v.eclairee).toBeGreaterThanOrEqual(0);
      expect(v.eclairee).toBeLessThanOrEqual(1);
      expect(Math.abs(v.dec)).toBeLessThan(30); // près de l'écliptique
    }
    expect(neptune.eclairee).toBeGreaterThan(0.99); // planète lointaine : toujours presque pleine
  });

  it('trouve la planète sous le doigt, la plus proche', () => {
    const points = [{ id: 'mars', x: 100, y: 100, rayon: 8 }, { id: 'jupiter', x: 118, y: 100, rayon: 12 }];
    expect(planeteSous(points, 104, 100)).toBe('mars');
    expect(planeteSous(points, 113, 100)).toBe('jupiter');
    expect(planeteSous(points, 300, 300)).toBeNull();
  });
});

describe('point sous une planète', () => {
  it('a la planète au zénith : latitude = déclinaison, longitude = ascension droite − temps sidéral', async () => {
    const { pointSousPlanete, planeteVue } = await import('../src/planetes-calcul.js');
    const { tempsSideral } = await import('../src/ciel-calcul.js');
    const date = new Date(Date.UTC(2026, 11, 1, 20));
    const p = pointSousPlanete('jupiter', date);
    const v = planeteVue('jupiter', date);
    expect(p.lat).toBeCloseTo(v.dec, 6);
    const ecart = ((((p.lng - (v.ra - tempsSideral(date))) % 360) + 540) % 360) - 180;
    expect(Math.abs(ecart)).toBeLessThan(1e-6);
    expect(p.lng).toBeGreaterThanOrEqual(-180);
    expect(p.lng).toBeLessThan(180);
  });
});

describe('ouverture des anneaux de Saturne', () => {
  it('par la tranche en mars 2025, bien ouverts en 2017 et en 2032', async () => {
    const { ouvertureAnneaux } = await import('../src/planetes-calcul.js');
    const deg = (d) => (ouvertureAnneaux(d) * 180) / Math.PI;
    expect(Math.abs(deg(new Date(Date.UTC(2025, 2, 23))))).toBeLessThan(2);
    expect(Math.abs(deg(new Date(Date.UTC(2017, 9, 16))))).toBeGreaterThan(24);
    expect(Math.abs(deg(new Date(Date.UTC(2032, 4, 1))))).toBeGreaterThan(20);
  });
});

describe('hauteur, visibilité et fiche', () => {
  it("l'étoile polaire reste à la hauteur de la latitude", async () => {
    const { hauteurAzimut } = await import('../src/planetes-calcul.js');
    for (const h of [0, 6, 12, 18]) {
      const v = hauteurAzimut(37.95, 89.26, 45.9, 6.87, new Date(Date.UTC(2026, 11, 2, h)));
      expect(v.hauteur).toBeGreaterThan(44.5);
      expect(v.hauteur).toBeLessThan(47.5);
    }
  });
  it('une fenêtre de visibilité est de nuit, la planète assez haute', async () => {
    const { visibiliteNuit, planeteVue, hauteurAzimut, HAUTEUR_MIN } = await import('../src/planetes-calcul.js');
    const { getPosition } = await import('suncalc');
    let trouvees = 0;
    for (const id of ['mars', 'jupiter', 'saturne', 'uranus', 'neptune']) {
      const f = visibiliteNuit(id, new Date(Date.UTC(2026, 11, 2, 12)), 45.9, 6.87);
      if (!f) continue;
      trouvees += 1;
      expect(f.fin.getTime()).toBeGreaterThanOrEqual(f.debut.getTime());
      const { instant } = f.maximum;
      const { ra, dec } = planeteVue(id, instant);
      expect(hauteurAzimut(ra, dec, 45.9, 6.87, instant).hauteur).toBeGreaterThan(HAUTEUR_MIN);
      expect((getPosition(instant, 45.9, 6.87).altitude * 180) / Math.PI).toBeLessThan(-6);
    }
    expect(trouvees).toBeGreaterThan(0);
  });
  it('points cardinaux et chiffres présents pour les sept planètes', async () => {
    const { cardinalDe, FICHES, PLANETES } = await import('../src/planetes-calcul.js');
    expect([0, 44, 90, 180, 225, 315, 359].map(cardinalDe)).toEqual(['N', 'NE', 'E', 'S', 'SO', 'NO', 'N']);
    for (const { id } of PLANETES) expect(FICHES[id]).toBeTruthy();
  });
});
