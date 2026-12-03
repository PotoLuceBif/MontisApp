import { describe, expect, it } from 'vitest';
import {
  passageAstre, surelevation3D,
  angleApparent, choisirEtiquettes, cretesCap, dedoublonner, directionCamera, directionVers, ecartCap, estVisible,
  pointA, pointCardinal, projeter, relierCretes, champHorizontal, choisirDepart, positionUtilisable,
  refraction, hauteurApparente, trajetAstre, profilHorizon, leverCoucherReels, pasRayon, poidsZones,
} from '../src/panorama-calcul.js';

const chamonix = { lng: 6.8694, lat: 45.9237, altitude: 1035 };
const montBlanc = { lng: 6.8652, lat: 45.8326, altitude: 4807 };

describe('direction et distance', () => {
  it('donne le cap et la distance du Mont Blanc depuis Chamonix', () => {
    const { cap, distance } = directionVers(chamonix, montBlanc);
    expect(distance).toBeGreaterThan(10000);
    expect(distance).toBeLessThan(10300);
    expect(cap).toBeGreaterThan(180);
    expect(cap).toBeLessThan(185);
  });

  it('retrouve le point de départ par le chemin inverse', () => {
    const p = pointA(chamonix, 37, 25000);
    const retour = directionVers(chamonix, p);
    expect(retour.distance).toBeCloseTo(25000, 0);
    expect(retour.cap).toBeCloseTo(37, 4);
  });

  it('mesure les écarts de cap par le plus court chemin', () => {
    expect(ecartCap(5, 355)).toBe(10);
    expect(ecartCap(355, 5)).toBe(-10);
    expect(ecartCap(180, 0)).toBe(-180);
  });

  it('nomme les points cardinaux', () => {
    expect(pointCardinal(2)).toBe('N');
    expect(pointCardinal(359)).toBe('N');
    expect(pointCardinal(225)).toBe('SO');
  });
});

describe('angle apparent', () => {
  it('abaisse un point lointain par la courbure, un peu rendue par la réfraction', () => {
    // À 100 km, la Terre « cache » environ 680 m (785 m sans réfraction)
    const plat = angleApparent(0, 100000, { courbure: false });
    const courbe = angleApparent(0, 100000);
    expect(plat).toBe(0);
    const chute = Math.tan((-courbe * Math.PI) / 180) * 100000;
    expect(chute).toBeGreaterThan(660);
    expect(chute).toBeLessThan(700);
  });

  it('regarde le Mont Blanc à une vingtaine de degrés depuis Chamonix', () => {
    const { distance } = directionVers(chamonix, montBlanc);
    const angle = angleApparent(montBlanc.altitude - chamonix.altitude, distance);
    expect(angle).toBeGreaterThan(19);
    expect(angle).toBeLessThan(21);
  });
});

describe('visibilité derrière le relief', () => {
  const depuis = { lng: 7, lat: 46, altitude: 1000 };
  const sommet = { ...pointA(depuis, 90, 20000), altitude: 2000 };

  it('voit un sommet sur une plaine', () => {
    const plaine = () => 1000;
    expect(estVisible(depuis, sommet, plaine).visible).toBe(true);
  });

  it('cache un sommet derrière une crête plus haute à mi-chemin', () => {
    const crete = { ...pointA(depuis, 90, 10000) };
    const relief = (lng) => (Math.abs(lng - crete.lng) < 0.01 ? 2000 : 1000);
    expect(estVisible(depuis, sommet, relief).visible).toBe(false);
  });

  it('ne se cache pas lui-même par le relief lu près de son sommet', () => {
    const relief = (lng) => (lng > sommet.lng - 0.002 ? 2010 : 1000);
    expect(estVisible(depuis, sommet, relief).visible).toBe(true);
  });

  it('cache un sommet lointain derrière la courbure de la Terre', () => {
    // Depuis 100 m, l'horizon de la mer est à 38 km : à 150 km, la Terre cache environ 850 m
    const bas = { ...depuis, altitude: 100 };
    const loin = { ...pointA(bas, 90, 150000), altitude: 300 };
    expect(estVisible(bas, loin, () => 0).visible).toBe(false);
    expect(estVisible(bas, loin, () => 0, { courbure: false }).visible).toBe(true);
    expect(estVisible(bas, { ...loin, altitude: 1500 }, () => 0).visible).toBe(true);
  });
});

describe('lignes de crête', () => {
  const depuis = { lng: 7, lat: 46, altitude: 1000 };
  // Une crête à 3 km (2 000 m, 20° au-dessus des yeux) devant une montagne qui dépasse à 10 km (5 000 m, 22°)
  const relief = (lng, lat, d) => {
    if (Math.abs(d - 3000) < 300) return 2000;
    if (Math.abs(d - 10000) < 800) return 5000;
    return 1000;
  };

  it('trouve la crête proche et l’horizon', () => {
    const cretes = cretesCap(depuis, 90, relief, { distanceMax: 20000 });
    expect(cretes).toHaveLength(2);
    expect(cretes[0].d).toBeGreaterThan(2600);
    expect(cretes[0].d).toBeLessThan(3400);
    expect(cretes[0].horizon).toBeUndefined();
    expect(cretes[1].h).toBe(5000);
    expect(cretes[1].horizon).toBe(true);
  });

  it('ne garde que l’horizon sur une pente régulière', () => {
    const pente = (lng, lat, d) => 1000 + d * 0.1;
    const cretes = cretesCap(depuis, 0, pente, { distanceMax: 5000 });
    expect(cretes).toHaveLength(1);
    expect(cretes[0].horizon).toBe(true);
  });

  it('relie les crêtes de caps voisins à même distance, et sépare les autres', () => {
    const colonnes = [10, 11, 12, 13, 14].map((cap) => ({
      cap,
      cretes: [{ d: 3000 + cap * 10, h: 2000 }, { d: 10000, h: 3500, horizon: true }],
    }));
    const lignes = relierCretes(colonnes);
    expect(lignes).toHaveLength(2);
    expect(lignes.map((l) => l.points.length)).toEqual([5, 5]);
    expect(lignes.find((l) => l.horizon).points[0].d).toBe(10000);
  });

  it('écarte les bouts de crête trop courts', () => {
    const colonnes = [1, 2].map((cap) => ({ cap, cretes: [{ d: 500, h: 1200 }] }));
    expect(relierCretes(colonnes)).toHaveLength(0);
  });

  it('garde l’horizon en une seule ligne même quand sa distance saute', () => {
    const colonnes = [1, 2, 3].map((cap) => ({ cap, cretes: [{ d: cap === 2 ? 60000 : 8000, h: 3000, horizon: true }] }));
    const lignes = relierCretes(colonnes);
    expect(lignes).toHaveLength(1);
    expect(lignes[0].horizon).toBe(true);
    expect(lignes[0].points.map((p) => p.d)).toEqual([8000, 60000, 8000]);
  });
});

describe('relief lu sans marches', () => {
  it('ne fait jamais un pas plus large qu’un pixel du relief', () => {
    expect(pasRayon(60000)).toBe(500);
    expect(pasRayon(60000, 212)).toBe(212);
    expect(pasRayon(1000, 26)).toBe(25); // jamais sous 25 m
  });

  it('passe en fondu d’une précision à la suivante près de la limite', () => {
    const rayons = [6000, 25000, 100000];
    expect(poidsZones(3000, rayons)).toEqual([{ zone: 0, poids: 1 }]);
    expect(poidsZones(4800, rayons)).toEqual([{ zone: 0, poids: 1 }]);
    const milieu = poidsZones(5400, rayons);
    expect(milieu.map((p) => p.zone)).toEqual([0, 1]);
    expect(milieu[0].poids).toBeCloseTo(0.5);
    expect(milieu[1].poids).toBeCloseTo(0.5);
    expect(poidsZones(6000, rayons)[0]).toEqual({ zone: 0, poids: 0 });
    expect(poidsZones(6001, rayons)).toEqual([{ zone: 1, poids: 1 }]);
    expect(poidsZones(99000, rayons)).toEqual([{ zone: 2, poids: 1 }]); // dernière zone : pas de fondu
    expect(poidsZones(150000, rayons)).toEqual([{ zone: 2, poids: 1 }]);
  });

  it('ne laisse pas une bosse dans l’imprécision du relief cacher la chaîne au loin', () => {
    // Le cas du Brévent : 3 m au-dessus des yeux à 50 m (3,4°), la chaîne à 15 km un peu plus bas en angle
    const depuis = { lng: 6.8381, lat: 45.9375, altitude: 2414 };
    const relief = (lng, lat, d) => (d <= 60 ? 2417 : d < 14000 ? 1500 : d < 15500 ? 3300 : 1500);
    const horizon = cretesCap(depuis, 66, relief, { distanceMax: 20000 }).find((c) => c.horizon);
    expect(horizon.d).toBeGreaterThan(14000);
    expect(horizon.h).toBe(3300);
  });

  it('attrape une crête lointaine étroite dans tous les caps voisins', () => {
    const depuis = { lng: 7, lat: 46, altitude: 1000 };
    // Une arête de 250 m de large à 60 km, 3 000 m ; relief lu en pixels de 212 m à cette distance
    const arete = (lng, lat, d) => (Math.abs(d - 60000) < 125 ? 3000 : 1000);
    arete.pixel = () => 212;
    const hauteurs = [0, 0.5, 1, 1.5, 2].map((cap) => cretesCap(depuis, cap, arete).find((c) => c.horizon).h);
    expect(hauteurs.every((h) => h === 3000)).toBe(true);
  });
});

describe('projection à l\'écran', () => {
  const vue = { cap: 180, inclinaison: 0, champ: 40, largeur: 400, hauteur: 800 };

  it('met la direction regardée au centre', () => {
    expect(projeter(180, 0, vue)).toEqual({ x: 200, y: 400 });
  });

  it('pose à droite ce qui est à l\'ouest quand on regarde au sud, et en haut ce qui monte', () => {
    const p = projeter(190, 5, vue);
    expect(p.x).toBeGreaterThan(200);
    expect(p.y).toBeLessThan(400);
  });

  it('met le bord du champ au bord de l\'écran', () => {
    expect(projeter(180, 20, vue).y).toBeCloseTo(0, 6);
  });

  it('descend l\'horizon quand on relève le téléphone', () => {
    expect(projeter(180, 0, { ...vue, inclinaison: 10 }).y).toBeGreaterThan(400);
  });

  it('ne dessine rien derrière soi', () => {
    expect(projeter(0, 0, vue)).toBeNull();
  });

  it('élargit le champ horizontal sur un écran large', () => {
    expect(champHorizontal(40, 800, 400)).toBeGreaterThan(40);
    expect(champHorizontal(40, 400, 400)).toBeCloseTo(40, 6);
  });
});

describe('orientation du téléphone', () => {
  it('regarde au nord, à l\'horizontale, téléphone debout face au nord', () => {
    const d = directionCamera({ alpha: 0, beta: 90, gamma: 0 });
    expect(d.cap).toBeCloseTo(0, 6);
    expect(d.inclinaison).toBeCloseTo(0, 6);
    expect(d.aPlat).toBe(false);
  });

  it('regarde à l\'ouest quand alpha vaut 90 (alpha tourne dans le sens inverse)', () => {
    expect(directionCamera({ alpha: 90, beta: 90, gamma: 0 }).cap).toBeCloseTo(270, 6);
  });

  it('lève les yeux quand on penche le haut du téléphone vers l\'arrière', () => {
    expect(directionCamera({ alpha: 0, beta: 110, gamma: 0 }).inclinaison).toBeCloseTo(20, 6);
  });

  it('prend le haut de l\'appareil quand il est à plat', () => {
    const d = directionCamera({ alpha: 90, beta: 0, gamma: 0 });
    expect(d.aPlat).toBe(true);
    expect(d.cap).toBeCloseTo(270, 6);
    expect(d.inclinaison).toBe(-60);
  });

  it('refuse un événement sans valeurs', () => {
    expect(directionCamera({ alpha: null, beta: 90, gamma: 0 })).toBeNull();
  });
});

describe('étiquettes', () => {
  it('garde les plus importantes et écarte les voisines trop proches', () => {
    const gardees = choisirEtiquettes([
      { id: 'a', x: 100, importance: 1 },
      { id: 'b', x: 110, importance: 5 },
      { id: 'c', x: 130, importance: 2 },
      { id: 'd', x: 60, importance: 0 },
    ], { ecart: 16 });
    expect(gardees.map((e) => e.id)).toEqual(['d', 'b', 'c']);
  });

  it('garde une seule fois un sommet lu dans deux tuiles', () => {
    const s = dedoublonner([
      { nom: 'Mont Blanc', lng: 6.8652, lat: 45.8326, altitude: null },
      { nom: 'Mont Blanc', lng: 6.8653, lat: 45.8327, altitude: 4807 },
      { nom: 'Dôme du Goûter', lng: 6.8457, lat: 45.8434, altitude: 4304 },
    ]);
    expect(s).toHaveLength(2);
    expect(s[0].altitude).toBe(4807);
  });
});

describe('point de départ', () => {
  const maintenant = 1_800_000_000_000;
  const centre = { lng: 6.4954, lat: 44.5644 }; // Embrun
  const proche = { lng: 6.50, lat: 44.57, precision: 15, instant: maintenant - 5000 };
  const loin = { lng: 6.36, lat: 44.70, precision: 15, instant: maintenant - 5000 }; // ~18 km

  it('part du point demandé par la fiche', () => {
    expect(choisirDepart({ point: centre, gps: proche, centre }, maintenant)).toEqual({ source: 'point', lieu: centre, autre: null });
  });

  it('part de la position quand la carte montre ses alentours, et propose le centre', () => {
    const d = choisirDepart({ gps: proche, centre }, maintenant);
    expect(d.source).toBe('gps');
    expect(d.autre).toBe('centre');
  });

  it('part du centre de la carte quand on regarde ailleurs, et propose la position', () => {
    const d = choisirDepart({ gps: loin, centre }, maintenant);
    expect(d.source).toBe('centre');
    expect(d.lieu).toBe(centre);
    expect(d.autre).toBe('gps');
  });

  it('écarte une position vieille ou approximative', () => {
    expect(positionUtilisable({ ...proche, instant: maintenant - 20 * 3600000 }, maintenant)).toBe(false);
    expect(positionUtilisable({ ...proche, precision: 3000 }, maintenant)).toBe(false);
    expect(choisirDepart({ gps: { ...proche, precision: 3000 }, centre }, maintenant)).toEqual({ source: 'centre', lieu: centre, autre: null });
  });

  it('ne propose rien quand position et centre se confondent', () => {
    expect(choisirDepart({ gps: { ...proche, lng: centre.lng, lat: centre.lat }, centre }, maintenant).autre).toBeNull();
  });
});

describe('soleil et Lune au-dessus du relief', () => {
  it('relève un astre d’environ un demi-degré à l’horizon, presque pas en haut du ciel', () => {
    expect(refraction(0)).toBeGreaterThan(0.45);
    expect(refraction(0)).toBeLessThan(0.6);
    expect(refraction(60)).toBeLessThan(0.02);
    expect(hauteurApparente(-5)).toBe(-5);
  });

  it('suit la trajectoire d’un astre pas à pas', () => {
    const trajet = trajetAstre((t) => ({ azimut: t / 1000, hauteur: 30 }), 0, 60000, 20000);
    expect(trajet.map((p) => p.t)).toEqual([0, 20000, 40000, 60000]);
    expect(trajet[1].azimut).toBe(20);
  });

  it('lit l’angle de l’horizon entre deux directions, nord compris', () => {
    const depuis = { altitude: 1000 };
    const points = [0, 90, 180, 270].map((cap) => ({ cap, d: 10000, h: cap === 90 ? 2000 : 1000 }));
    const horizon = profilHorizon(points, depuis);
    expect(horizon(90)).toBeGreaterThan(5);
    expect(horizon(45)).toBeCloseTo(horizon(90) / 2 + horizon(0) / 2, 6);
    expect(horizon(315)).toBeCloseTo(horizon(0), 6);
  });

  it('trouve le vrai lever et le vrai coucher derrière une montagne', () => {
    // Soleil qui monte de −10° à 30° puis redescend, horizon à 10° partout
    const trajet = [];
    for (let i = 0; i <= 80; i += 1) trajet.push({ t: i * 1000, azimut: 90 + i, hauteur: 30 - Math.abs(40 - i) });
    const { lever, coucher } = leverCoucherReels(trajet, () => 10);
    expect(lever).toBe(20000); // hauteur 10° au point 20
    expect(coucher).toBe(60000);
  });

  it('ne trouve rien quand l’astre reste caché', () => {
    const trajet = [0, 1, 2].map((i) => ({ t: i, azimut: 180, hauteur: 5 }));
    expect(leverCoucherReels(trajet, () => 10)).toEqual({ lever: null, coucher: null });
  });
});

describe('passageAstre', () => {
  // Une heure par point ; l'astre est levé de 3 à 6 h, puis de 17 à 22 h
  const trajet = Array.from({ length: 24 }, (_, h) => ({ t: h, azimut: 0, hauteur: (h >= 3 && h <= 6) || (h >= 17 && h <= 22) ? 10 : -5 }));
  it('garde le passage en cours', () => {
    expect(passageAstre(trajet, 4)).toEqual([3, 6]);
    expect(passageAstre(trajet, 20)).toEqual([17, 22]);
  });
  it('prend le prochain quand l’astre est couché, sinon le dernier', () => {
    expect(passageAstre(trajet, 10)).toEqual([17, 22]);
    expect(passageAstre(trajet, 23)).toEqual([17, 22]);
  });
  it('tient compte du relief', () => {
    expect(passageAstre(trajet, 4, () => 20)).toBeNull();
  });
});

describe('boussole', () => {
  it('déclinaison magnétique : ordre de grandeur en France, nulle loin de l\'Europe', async () => {
    const { declinaisonMagnetique } = await import('../src/panorama-calcul.js');
    const d = new Date(Date.UTC(2026, 11, 2));
    expect(declinaisonMagnetique(45.92, 6.87, d)).toBeGreaterThan(2.5);
    expect(declinaisonMagnetique(45.92, 6.87, d)).toBeLessThan(4);
    expect(declinaisonMagnetique(48.86, 2.35, d)).toBeGreaterThan(1.2);
    expect(declinaisonMagnetique(48.86, 2.35, d)).toBeLessThan(2.6);
    expect(declinaisonMagnetique(48.39, -4.49, d)).toBeLessThan(0.5);
    expect(declinaisonMagnetique(40.7, -74, d)).toBe(0);
  });
  it('roulis : nul téléphone droit, égal à la rotation autour de la caméra, compensé en paysage', async () => {
    const { roulisCamera } = await import('../src/panorama-calcul.js');
    // Angles du W3C d'une position donnée par les axes de l'appareil (colonnes x, y, z dans est, nord, haut)
    const euler = (x, y, z) => {
      const deg = 180 / Math.PI;
      return { alpha: Math.atan2(-y[0], y[1]) * deg, beta: Math.asin(y[2]) * deg, gamma: Math.atan2(-x[2], z[2]) * deg };
    };
    // Debout face au nord, penché de θ dans le sens inverse des aiguilles d'une montre
    const pose = (theta) => {
      const [c, s] = [Math.cos((theta * Math.PI) / 180), Math.sin((theta * Math.PI) / 180)];
      return euler([c, 0, s], [-s, 0, c], [0, -1, 0]);
    };
    expect(Math.abs(roulisCamera({ alpha: 0, beta: 90, gamma: 0 }))).toBeLessThan(1e-6);
    expect(roulisCamera(pose(20))).toBeCloseTo(20, 3);
    expect(roulisCamera(pose(-35))).toBeCloseTo(-35, 3);
    // Écran tourné de 90° (paysage) : compté depuis l'écran
    expect(roulisCamera(pose(90), 90)).toBeCloseTo(0, 3);
  });
  it('lissage du cap : amortit le tremblement, suit un vrai mouvement, passe le nord', async () => {
    const { lisserCap } = await import('../src/panorama-calcul.js');
    expect(lisserCap(100, 102, 16)).toBeLessThan(100.3);
    expect(lisserCap(100, 150, 16)).toBeGreaterThan(115);
    const c = lisserCap(359, 1, 1000);
    expect(c < 2 || c > 358).toBe(true);
    expect(lisserCap(null, 370, 16)).toBe(10);
  });
});

describe('Horizon : hauteur de la caméra 3D', () => {
  it('sur le plat, 4 m', () => {
    expect(surelevation3D(830, [830, 831, 829, 832])).toBe(4);
  });
  it('sur une pente, au-dessus du versant proche', () => {
    expect(surelevation3D(830, [835, 842, 838])).toBe(14);
  });
  it('jamais plus de 20 m, et les lectures manquantes ignorées', () => {
    expect(surelevation3D(830, [900, Number.NaN])).toBe(20);
    expect(surelevation3D(830, [])).toBe(4);
  });
});
