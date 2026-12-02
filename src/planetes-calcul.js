// Planètes du système solaire dans le ciel de l'espace (demande du propriétaire du 29 novembre 2026) : position
// vue de la Terre à un instant, distance et part éclairée. Éléments orbitaux approchés du JPL (E. M. Standish,
// « Keplerian Elements for Approximate Positions of the Major Planets », valables de 1800 à 2050) : environ une
// minute d'arc, bien en dessous de ce qui se voit à l'écran. Calcul pur, sans réseau : marche hors ligne.

import { getPosition } from 'suncalc';
import { tempsSideral } from './ciel-calcul.js';

const RAD = Math.PI / 180;
const OBLIQUITE = 23.43928 * RAD; // écliptique J2000
export const KM_PAR_UA = 149597870.7;

// [a (ua), e, I, L, ϖ, Ω] en J2000 (degrés), puis leur variation par siècle
const ELEMENTS = {
  mercure: [[0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593], [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081]],
  venus: [[0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255], [0.0000039, -0.00004107, -0.0007889, 58517.81538729, 0.00268329, -0.27769418]],
  terre: [[1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0], [0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0]],
  mars: [[1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891], [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343]],
  jupiter: [[5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909], [-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106]],
  saturne: [[9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448], [-0.0012506, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794]],
  uranus: [[19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.9542763, 74.01692503], [-0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589]],
  neptune: [[30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574], [0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664]],
};

// Les sept, dans l'ordre depuis le soleil, avec leur taille dessinée (diamètre en px, agrandie pour être repérée :
// la vraie serait sous le pixel) et leur diamètre réel (km)
export const PLANETES = [
  { id: 'mercure', taille: 13, diametre: 4879 },
  { id: 'venus', taille: 17, diametre: 12104 },
  { id: 'mars', taille: 15, diametre: 6779 },
  { id: 'jupiter', taille: 24, diametre: 139820 },
  { id: 'saturne', taille: 30, diametre: 116460 }, // anneaux compris : le disque en fait 46 %
  { id: 'uranus', taille: 17, diametre: 50724 },
  { id: 'neptune', taille: 17, diametre: 49244 },
];

const siecles = (date) => (date.getTime() / 86400000 + 2440587.5 - 2451545) / 36525;

// Équation de Kepler (E − e sin E = M), par Newton
function anomalieExcentrique(M, e) {
  let E = M + e * Math.sin(M);
  for (let i = 0; i < 8; i += 1) {
    const dE = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= dE;
    if (Math.abs(dE) < 1e-10) break;
  }
  return E;
}

// Position héliocentrique dans l'écliptique J2000 (ua)
export function positionHeliocentrique(id, date) {
  const T = siecles(date);
  const [base, taux] = ELEMENTS[id];
  const [a, e, I, L, peri, noeud] = base.map((v, i) => v + taux[i] * T);
  const omega = (peri - noeud) * RAD;
  const O = noeud * RAD;
  const i = I * RAD;
  let M = ((L - peri) % 360 + 540) % 360 - 180;
  M *= RAD;
  const E = anomalieExcentrique(M, e);
  const xp = a * (Math.cos(E) - e);
  const yp = a * Math.sqrt(1 - e * e) * Math.sin(E);
  const [co, so, cO, sO, ci, si] = [Math.cos(omega), Math.sin(omega), Math.cos(O), Math.sin(O), Math.cos(i), Math.sin(i)];
  return {
    x: (co * cO - so * sO * ci) * xp + (-so * cO - co * sO * ci) * yp,
    y: (co * sO + so * cO * ci) * xp + (-so * sO + co * cO * ci) * yp,
    z: so * si * xp + co * si * yp,
  };
}

// Une planète vue de la Terre : ascension droite et déclinaison (degrés, comme le catalogue des étoiles), distance à la
// Terre et au soleil (ua), part éclairée vue d'ici (0 à 1)
export function planeteVue(id, date) {
  const p = positionHeliocentrique(id, date);
  const t = positionHeliocentrique('terre', date);
  const [x, y, z] = [p.x - t.x, p.y - t.y, p.z - t.z];
  // Écliptique → équateur
  const ye = y * Math.cos(OBLIQUITE) - z * Math.sin(OBLIQUITE);
  const ze = y * Math.sin(OBLIQUITE) + z * Math.cos(OBLIQUITE);
  const distance = Math.hypot(x, ye, ze);
  const r = Math.hypot(p.x, p.y, p.z);
  const R = Math.hypot(t.x, t.y, t.z);
  // Angle de phase (soleil – planète – Terre)
  const cosPhase = Math.max(-1, Math.min(1, (r * r + distance * distance - R * R) / (2 * r * distance)));
  return {
    id,
    ra: ((Math.atan2(ye, x) / RAD) + 360) % 360,
    dec: Math.asin(ze / distance) / RAD,
    distance,
    distanceSoleil: r,
    eclairee: (1 + cosPhase) / 2,
  };
}

export const planetesVues = (date) => PLANETES.map(({ id }) => planeteVue(id, date));

// Planète sous le doigt : la plus proche à moins de son rayon + `marge` px. points : [{ id, x, y, rayon }]
export function planeteSous(points, x, y, marge = 14) {
  let meilleure = null;
  for (const p of points) {
    const ecart = Math.hypot(p.x - x, p.y - y);
    if (ecart <= p.rayon + marge && (!meilleure || ecart < meilleure.ecart)) meilleure = { id: p.id, ecart };
  }
  return meilleure?.id ?? null;
}

// Point de la Terre qui a la planète au zénith (recherche d'une planète : la vue de l'espace se cale dessus,
// comme pour la Lune, vueLuneAuNord de terre-vue-calcul.js)
export function pointSousPlanete(id, date) {
  const { ra, dec } = planeteVue(id, date);
  return { lat: dec, lng: ((((ra - tempsSideral(date)) % 360) + 540) % 360) - 180 };
}

// Ouverture des anneaux de Saturne vus d'ici (radians) : hauteur de la Terre au-dessus du plan des anneaux, vu de
// Saturne. Nulle tous les 15 ans environ (anneaux par la tranche, mars 2025), jusqu'à ±27° entre deux.
// Pôle nord de Saturne (UAI) : ascension droite 40,589°, déclinaison 83,537°.
const POLE_SATURNE = [40.589 * RAD, 83.537 * RAD];
export function ouvertureAnneaux(date) {
  const { ra, dec } = planeteVue('saturne', date);
  const [a, d] = [ra * RAD, dec * RAD];
  const [ap, dp] = POLE_SATURNE;
  const scalaire = Math.cos(dp) * Math.cos(ap) * Math.cos(d) * Math.cos(a) + Math.cos(dp) * Math.sin(ap) * Math.cos(d) * Math.sin(a) + Math.sin(dp) * Math.sin(d);
  return Math.asin(-scalaire);
}

// ---------- Fiche d'une planète (Espace, lot 1, 2 décembre 2026) ----------
// Durée du jour solaire (heures), de l'année (jours terrestres), lunes connues en 2025, température (°C : moyenne,
// ou [min, max] quand l'écart est énorme ; pour les géantes, au sommet des nuages)
export const FICHES = {
  mercure: { jour: 4222.6, annee: 87.97, lunes: 0, temperature: [-173, 427] },
  venus: { jour: 2802, annee: 224.7, lunes: 0, temperature: 464 },
  mars: { jour: 24.66, annee: 687, lunes: 2, temperature: -63 },
  jupiter: { jour: 9.93, annee: 4333, lunes: 97, temperature: -110 },
  saturne: { jour: 10.66, annee: 10759, lunes: 274, temperature: -140 },
  uranus: { jour: 17.24, annee: 30687, lunes: 29, temperature: -195 },
  neptune: { jour: 16.11, annee: 60190, lunes: 16, temperature: -200 },
};

// Hauteur au-dessus de l'horizon et azimut (degrés, depuis le nord vers l'est) d'un point du ciel (ra, dec en
// degrés) vu de (lat, lng) à `date`
export function hauteurAzimut(ra, dec, lat, lng, date) {
  const H = (tempsSideral(date) + lng - ra) * RAD;
  const d = dec * RAD;
  const p = lat * RAD;
  const hauteur = Math.asin(Math.sin(p) * Math.sin(d) + Math.cos(p) * Math.cos(d) * Math.cos(H));
  const azimut = Math.atan2(-Math.cos(d) * Math.sin(H), Math.sin(d) * Math.cos(p) - Math.cos(d) * Math.cos(H) * Math.sin(p));
  return { hauteur: hauteur / RAD, azimut: ((azimut / RAD) + 360) % 360 };
}

// Prochaine fenêtre d'observation dans les 24 h qui suivent `date` : la planète à plus de 5° au-dessus de l'horizon
// pendant la nuit (soleil à plus de 6° sous l'horizon). Rend null si elle n'est pas observable (trop près du soleil,
// ou levée seulement de jour), sinon { debut, fin, maintenant, maximum: { instant, hauteur, azimut } }
export const HAUTEUR_MIN = 5;
export const SOLEIL_NUIT = -6;
export function visibiliteNuit(id, date, lat, lng, { pas = 10 } = {}) {
  const depart = date.getTime();
  let fenetre = null;
  for (let m = 0; m <= 24 * 60; m += pas) {
    const instant = new Date(depart + m * 60000);
    const { ra, dec } = planeteVue(id, instant);
    const { hauteur, azimut } = hauteurAzimut(ra, dec, lat, lng, instant);
    const soleil = getPosition(instant, lat, lng).altitude / RAD;
    const visible = hauteur > HAUTEUR_MIN && soleil < SOLEIL_NUIT;
    if (visible) {
      fenetre ??= { debut: instant, fin: instant, maintenant: m === 0, maximum: { instant, hauteur, azimut } };
      fenetre.fin = instant;
      if (hauteur > fenetre.maximum.hauteur) fenetre.maximum = { instant, hauteur, azimut };
    } else if (fenetre) break;
  }
  return fenetre;
}

// Point cardinal le plus proche d'un azimut : N, NE, E, SE, S, SO, O, NO
export const cardinalDe = (azimut) => ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'][Math.round((((azimut % 360) + 360) % 360) / 45) % 8];
