// Calculs purs du quiz de géographie (lot P.4a) : noms des pays, saisie tolérante, tirages, scores.
// Les noms viennent d'Intl.DisplayNames ; quelques-uns sont fixés ici pour ne pas dépendre du navigateur.

export const ZONES = ['europe', 'monde', 'afrique', 'asie', 'ameriques', 'oceanie'];
export const LONGUEUR_COURTE = 10;

// Durée du mode Liste, en secondes, selon le nombre de pays à nommer
export const DUREES_LISTE = { europe: 480, monde: 1200, afrique: 540, asie: 540, ameriques: 420, oceanie: 180 };

const NOMS = {
  fr: { CG: 'Congo', CD: 'République démocratique du Congo', MM: 'Birmanie', PS: 'Palestine', VA: 'Vatican' },
  en: {
    AG: 'Antigua and Barbuda', BA: 'Bosnia and Herzegovina', CG: 'Republic of the Congo', CD: 'DR Congo',
    MM: 'Myanmar', KN: 'Saint Kitts and Nevis', LC: 'Saint Lucia', VC: 'Saint Vincent and the Grenadines',
    ST: 'São Tomé and Príncipe', TT: 'Trinidad and Tobago', PS: 'Palestine', VA: 'Vatican City', TR: 'Turkey',
  },
};

// Autres noms acceptés à la saisie (déjà normalisés)
const ALIAS = {
  fr: {
    CZ: ['republique tcheque'], BY: ['belarus', 'bielorussie'], CD: ['rdc', 'congo kinshasa', 'rd congo'],
    CG: ['congo brazzaville', 'republique du congo'], MM: ['myanmar'], GB: ['grande bretagne', 'uk'],
    US: ['usa', 'etats unis d amerique'], TL: ['timor leste'], SZ: ['swaziland'], MK: ['macedoine'],
    VA: ['saint siege', 'etat de la cite du vatican', 'cite du vatican'], NL: ['hollande'], VN: ['vietnam'],
    SV: ['el salvador'], CV: ['cabo verde'], AE: ['emirats', 'eau'], KG: ['kirghizie', 'kirghizistan'],
    FM: ['etats federes de micronesie'], BA: ['bosnie'], PS: ['territoires palestiniens', 'etat de palestine'],
    KN: ['saint kitts et nevis'], DO: ['dominicaine'], CF: ['centrafrique'], MD: ['moldova'],
  },
  en: {
    CZ: ['czech republic'], BY: ['byelorussia'], CD: ['drc', 'democratic republic of the congo', 'congo kinshasa'],
    CG: ['congo', 'congo brazzaville'], MM: ['burma'], GB: ['uk', 'great britain', 'britain'],
    US: ['usa', 'america', 'united states of america'], CI: ['ivory coast'], TL: ['east timor'], SZ: ['swaziland'],
    MK: ['macedonia'], VA: ['vatican', 'holy see'], NL: ['holland'], TR: ['turkiye'], CV: ['cabo verde'],
    PS: ['palestinian territories', 'state of palestine'], BA: ['bosnia'], KN: ['st kitts and nevis'],
    LC: ['st lucia'], VC: ['st vincent and the grenadines'], AE: ['uae', 'emirates'], FM: ['federated states of micronesia'],
  },
};

const ARTICLES = /^(?:le |la |les |l |the )/;

// Minuscules, sans accents ni ponctuation, « & » lu « et » ou « and », sans article de tête
export function normaliser(texte, langue = 'fr') {
  return String(texte || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, langue === 'en' ? ' and ' : ' et ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(ARTICLES, '')
    .replace(/^st /, 'saint ');
}

// `noms` : fonction code → nom affiché (Intl.DisplayNames dans l'appli)
export function nomPays(code, langue, noms) {
  return NOMS[langue]?.[code] || noms(code) || code;
}

// Pour chaque pays, ses écritures acceptées
export function index(codes, langue, noms) {
  return codes.map((code) => {
    const nom = nomPays(code, langue, noms);
    const ecritures = new Set([normaliser(nom, langue), normaliser(noms(code), langue)]);
    for (const alias of ALIAS[langue]?.[code] || []) ecritures.add(normaliser(alias, langue));
    ecritures.delete('');
    return { code, nom, ecritures: [...ecritures] };
  });
}

// Pour chaque capitale, son nom dans la langue de l'appli ; son nom dans l'autre langue et ses autres noms sont acceptés
export function indexCapitales(pays, langue) {
  return pays.map(({ code, capitale }) => {
    const nom = capitale[langue] || capitale.fr;
    const ecritures = new Set([nom, capitale.fr, capitale.en, ...(capitale.autres || [])].map((n) => normaliser(n, langue)));
    ecritures.delete('');
    return { code, nom, ecritures: [...ecritures] };
  });
}

// Écart de saisie (Levenshtein, deux lettres inversées comptent pour une faute), arrêté au-delà de `max`
export function ecart(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let avant = null;
  let precedente = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const ligne = [i];
    let mini = i;
    for (let j = 1; j <= b.length; j += 1) {
      ligne[j] = Math.min(precedente[j] + 1, ligne[j - 1] + 1, precedente[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (avant && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) ligne[j] = Math.min(ligne[j], avant[j - 2] + 1);
      mini = Math.min(mini, ligne[j]);
    }
    if (mini > max) return max + 1;
    avant = precedente;
    precedente = ligne;
  }
  return precedente[b.length];
}

// Le pays saisi : écriture exacte, ou une faute de frappe sur un nom assez long si un seul pays s'en approche
export function reconnaitre(saisie, entrees, { tolerant = false, langue = 'fr' } = {}) {
  const texte = normaliser(saisie, langue);
  if (!texte) return null;
  const exact = entrees.find((e) => e.ecritures.includes(texte));
  if (exact || !tolerant || texte.length < 6) return exact?.code || null;
  const proches = entrees.filter((e) => e.ecritures.some((ecriture) => ecriture.length >= 6 && ecart(texte, ecriture, 1) <= 1));
  return proches.length === 1 ? proches[0].code : null;
}

// Suggestions pendant la saisie : les noms qui commencent par le texte, puis ceux qui le contiennent
export function suggerer(saisie, entrees, { max = 5, langue = 'fr' } = {}) {
  const texte = normaliser(saisie, langue);
  if (!texte) return [];
  const debut = [];
  const dedans = [];
  for (const e of entrees) {
    if (e.ecritures.some((ecriture) => ecriture.startsWith(texte))) debut.push(e);
    else if (e.ecritures.some((ecriture) => ecriture.includes(texte))) dedans.push(e);
  }
  const ordre = (a, b) => a.nom.localeCompare(b.nom, langue);
  return [...debut.sort(ordre), ...dedans.sort(ordre)].slice(0, max).map((e) => e.code);
}

// Tirage de Fisher-Yates ; `aleatoire` remplaçable pour les tests
export function melanger(liste, aleatoire = Math.random) {
  const copie = [...liste];
  for (let i = copie.length - 1; i > 0; i -= 1) {
    const j = Math.floor(aleatoire() * (i + 1));
    [copie[i], copie[j]] = [copie[j], copie[i]];
  }
  return copie;
}

export function paysDeZone(pays, zone) {
  return pays.filter((p) => zone === 'monde' || p.zones.includes(zone)).map((p) => p.code);
}

// Drapeaux identiques ou presque : jamais proposés ensemble, la réponse serait une loterie
const JUMEAUX = [['MC', 'ID'], ['TD', 'RO']];
export const jumeau = (code) => JUMEAUX.find((paire) => paire.includes(code))?.find((c) => c !== code) || null;

// Quatre choix : la bonne réponse et trois autres de la zone (du monde si la zone est trop petite), dans le désordre
export function proposerChoix(bonne, zone, tous, { nombre = 4, aleatoire = Math.random } = {}) {
  const exclu = jumeau(bonne);
  const autres = (liste) => melanger(liste.filter((c) => c !== bonne && c !== exclu), aleatoire);
  let leurres = autres(zone).slice(0, nombre - 1);
  if (leurres.length < nombre - 1) {
    leurres = [...leurres, ...autres(tous).filter((c) => !leurres.includes(c))].slice(0, nombre - 1);
  }
  return melanger([bonne, ...leurres], aleatoire);
}

export function cleRecord({ mode, zone, longueur, niveau, sens }) {
  return mode === 'liste' ? `liste-${zone}` : `${mode}-${sens}-${niveau}-${longueur}-${zone}`;
}

// Le meilleur de deux résultats : plus de bonnes réponses, puis moins de temps
export function meilleur(ancien, nouveau) {
  if (!ancien) return nouveau;
  if (nouveau.bonnes !== ancien.bonnes) return nouveau.bonnes > ancien.bonnes ? nouveau : ancien;
  return nouveau.duree < ancien.duree ? nouveau : ancien;
}

export function formatChrono(secondes) {
  const s = Math.max(0, Math.round(secondes));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

// ---------- Où est-ce ? (lot P.4b) ----------

const RAYON_TERRE = 6371; // km

// Distance à vol d'oiseau, en km
export function distanceKm([lng1, lat1], [lng2, lat2]) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * RAYON_TERRE * Math.asin(Math.min(1, Math.sqrt(a)));
}

// Point dans un anneau (lancer de rayon)
function dansAnneau([x, y], anneau) {
  let dedans = false;
  for (let i = 0, j = anneau.length - 1; i < anneau.length; j = i++) {
    const [xi, yi] = anneau[i];
    const [xj, yj] = anneau[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dedans = !dedans;
  }
  return dedans;
}

// Point dans un MultiPolygon GeoJSON (trous compris)
export function dansPays(point, multipolygone) {
  return multipolygone.some(([exterieur, ...trous]) => dansAnneau(point, exterieur) && !trous.some((trou) => dansAnneau(point, trou)));
}

// Point à montrer dans le pays (sommet d'une fiche) : un sommet de frontière (Everest, Zugspitze) tombe souvent juste
// hors du contour simplifié ; il va alors au plus proche point du pays, cherché en cercles autour de lui, poussé de
// `marge` km vers l'intérieur. Au-delà de `rayon` km (île lointaine, outre-mer), il reste à sa place
export function pointDansPays(point, multipolygone, marge = 8, rayon = 60) {
  if (!point || !multipolygone || dansPays(point, multipolygone)) return point;
  const kx = Math.cos((point[1] * Math.PI) / 180) * 111.32;
  const decale = (km, angle) => [point[0] + (km * Math.cos(angle)) / kx, point[1] + (km * Math.sin(angle)) / 110.57];
  for (let km = 2; km <= rayon; km += 2) {
    for (let i = 0; i < 32; i += 1) {
      const angle = (i / 32) * 2 * Math.PI;
      if (!dansPays(decale(km, angle), multipolygone)) continue;
      const loin = decale(km + marge, angle);
      return dansPays(loin, multipolygone) ? loin : decale(km, angle);
    }
  }
  return point;
}

// Distance d'un point à un segment, en km, sur une projection plate autour du point (assez juste à l'échelle d'un pays)
function distanceSegment(p, a, b) {
  const kx = Math.cos((p[1] * Math.PI) / 180) * 111.32;
  const ky = 110.57;
  const ax = (a[0] - p[0]) * kx;
  const ay = (a[1] - p[1]) * ky;
  const bx = (b[0] - p[0]) * kx;
  const by = (b[1] - p[1]) * ky;
  const dx = bx - ax;
  const dy = by - ay;
  const long2 = dx * dx + dy * dy;
  const u = long2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / long2)) : 0;
  return Math.hypot(ax + u * dx, ay + u * dy);
}

// Distance au pays, en km : 0 dedans, sinon jusqu'au bord le plus proche
export function distancePays(point, multipolygone) {
  if (dansPays(point, multipolygone)) return 0;
  let mini = Infinity;
  for (const polygone of multipolygone) {
    for (const anneau of polygone) {
      for (let i = 1; i < anneau.length; i += 1) {
        // Les bords à l'autre bout du monde ne comptent pas : la projection plate n'y vaut rien
        if (Math.abs(anneau[i][0] - point[0]) > 60 && Math.abs(anneau[i - 1][0] - point[0]) > 60) continue;
        mini = Math.min(mini, distanceSegment(point, anneau[i - 1], anneau[i]));
      }
    }
  }
  return mini === Infinity ? distanceKm(point, multipolygone[0][0][0]) : mini;
}

// Taille d'un pays, en km : la diagonale de son emprise
export const taillePays = ([ouest, sud, est, nord]) => distanceKm([ouest, sud], [est, nord]);

// Écart accepté pour une ville : 150 km dans le monde ; dans un pays, selon sa taille (de 15 à 120 km)
export function seuilVille(emprisePays = null) {
  if (!emprisePays) return 150;
  return Math.round(Math.min(120, Math.max(15, taillePays(emprisePays) * 0.05)));
}

// Un petit pays se touche mal : un appui à moins de 40 km de lui compte
export const SEUIL_PETIT_PAYS = 40;

// Archipels et pays éclatés (retour du propriétaire du 23 novembre 2026) : un appui au milieu de leurs îles compte,
// dans l'enveloppe convexe de chaque groupe d'îles, marge comprise (l'appli écarte d'abord un appui sur un autre pays).
export const ARCHIPELS = new Set([
  'ID', 'PH', 'JP', 'MV', 'FJ', 'BS', 'KI', 'TV', 'FM', 'MH', 'SC', 'CV', 'TO', 'VU', 'SB', 'GR', 'DK',
  'PW', 'WS', 'KM', 'ST', 'AG', 'KN', 'VC', 'MT',
]);
export const MARGE_ARCHIPEL = 60; // km
// Des îles trop petites pour les contours du jeu, mais qui font l'étendue de l'archipel (coins approchés)
const ILES_ABSENTES = {
  MV: [[72.9, 7.1], [73.6, 7.1], [73.5, -0.7], [73.0, -0.7]],
  SC: [[53.0, -3.7], [56.3, -3.7], [56.3, -5.4], [53.0, -5.4]],
  TV: [[176.1, -5.7], [176.3, -6.3], [179.9, -10.8], [179.0, -10.6]],
  MH: [[162.3, 11.5], [165.4, 11.6], [170.0, 12.2], [168.7, 4.6]],
  FJ: [[-178.4, -16.5], [-178.9, -19.2]],
};
// Deux îles plus éloignées que ça forment deux groupes (Kiribati : îles Gilbert, Phoenix et de la Ligne)
const ECART_GROUPES = 700; // km

// Longitudes d'un seul tenant : un pays à cheval sur l'antiméridien (Fidji, Kiribati) passe de 0 à 360
const recoller = (points, decale) => (decale ? points.map(([x, y]) => [x < 0 ? x + 360 : x, y]) : points);

// Enveloppe convexe (chaîne monotone), sur les longitudes et latitudes : assez juste à l'échelle d'un archipel
export function enveloppe(points) {
  const tries = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (tries.length < 3) return tries;
  const tour = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const bas = [];
  const haut = [];
  for (const p of tries) {
    while (bas.length >= 2 && tour(bas[bas.length - 2], bas[bas.length - 1], p) <= 0) bas.pop();
    bas.push(p);
  }
  for (const p of [...tries].reverse()) {
    while (haut.length >= 2 && tour(haut[haut.length - 2], haut[haut.length - 1], p) <= 0) haut.pop();
    haut.push(p);
  }
  return [...bas.slice(0, -1), ...haut.slice(0, -1)];
}

// Zones d'un archipel : une enveloppe fermée par groupe d'îles proches ; aucune pour un autre pays
export function zonesArchipel(code, multipolygone) {
  if (!ARCHIPELS.has(code)) return [];
  const iles = [...multipolygone.map(([exterieur]) => exterieur), ...(ILES_ABSENTES[code] || []).map((p) => [p])];
  const xs = iles.flat().map(([x]) => x);
  const decale = Math.max(...xs) - Math.min(...xs) > 180;
  const groupes = iles.map((ile) => [recoller(ile, decale)]);
  // Regroupement de proche en proche : deux groupes dont deux points sont à moins d'ECART_GROUPES fusionnent
  const proches = (a, b) => a.flat().some((p) => b.flat().some((q) => distanceKm(p, q) < ECART_GROUPES));
  for (let fusion = true; fusion;) {
    fusion = false;
    for (let i = 0; i < groupes.length && !fusion; i += 1) {
      for (let j = i + 1; j < groupes.length && !fusion; j += 1) {
        if (!proches(groupes[i], groupes[j])) continue;
        groupes[i] = [...groupes[i], ...groupes[j]];
        groupes.splice(j, 1);
        fusion = true;
      }
    }
  }
  return groupes.map((groupe) => {
    const contour = enveloppe(groupe.flat());
    return { decale, anneau: [...contour, contour[0]] };
  });
}

// Un appui dans l'une des zones, ou à moins de `marge` km de son bord
export function dansArchipel(point, zones, marge = MARGE_ARCHIPEL) {
  return zones.some(({ decale, anneau }) => {
    const p = decale && point[0] < 0 ? [point[0] + 360, point[1]] : point;
    return distancePays(p, [[anneau]]) <= marge;
  });
}

// ---------- Révise tes erreurs ----------
// Une erreur : « drapeau:FR », « capitale:FR », « pays:FR » (où est ce pays), « ville:123 »
export function noterErreur(erreurs, cle, juste) {
  const sans = erreurs.filter((e) => e !== cle);
  return juste ? sans : [cle, ...sans].slice(0, 300);
}

export function lireErreur(cle) {
  const [type, id] = String(cle).split(':');
  return { type, id: type === 'ville' ? Number(id) : id };
}

// ---------- Fiches des pays ----------

// Régions de chaque continent, dans l'ordre de la carte (du nord au sud, d'ouest en est)
export const ORDRE_REGIONS = [
  'northern-europe', 'western-europe', 'southern-europe', 'eastern-europe',
  'northern-africa', 'western-africa', 'middle-africa', 'eastern-africa', 'southern-africa',
  'western-asia', 'central-asia', 'southern-asia', 'eastern-asia', 'south-eastern-asia',
  'northern-america', 'central-america', 'caribbean', 'south-america',
  'australia-and-new-zealand', 'melanesia', 'micronesia', 'polynesia',
];

// Les pays d'une zone groupés par région, triés par endroit : régions dans l'ordre de la carte, pays d'ouest en est
export function trierFiches(pays, zone) {
  const groupes = new Map();
  for (const p of pays.filter((x) => zone === 'monde' || x.zones.includes(zone))) {
    if (!groupes.has(p.region)) groupes.set(p.region, []);
    groupes.get(p.region).push(p);
  }
  const rang = (region) => (ORDRE_REGIONS.includes(region) ? ORDRE_REGIONS.indexOf(region) : ORDRE_REGIONS.length);
  return [...groupes.entries()]
    .sort(([a], [b]) => rang(a) - rang(b))
    .map(([region, liste]) => ({ region, codes: liste.sort((a, b) => a.centre[0] - b.centre[0]).map((p) => p.code) }));
}

// Liste chrono : un nom tapé est pris tout seul seulement s'il n'est le début d'aucun autre pays restant à trouver
// (« UK » attend : « Ukraine » commence pareil ; de même Niger et Nigeria, Guinée et Guinée-Bissau, Soudan, Congo).
// Un pays déjà trouvé ne coupe pas la saisie : on peut être en train d'écrire un autre nom.
export function priseAuVol(saisie, entrees, trouves = [], langue = 'fr') {
  const texte = normaliser(saisie, langue);
  if (!texte) return null;
  const exact = entrees.find((e) => e.ecritures.includes(texte));
  if (!exact || trouves.includes(exact.code)) return null;
  const ambigu = entrees.some((e) => e.code !== exact.code && !trouves.includes(e.code)
    && e.ecritures.some((ecriture) => ecriture.length > texte.length && ecriture.startsWith(texte)));
  return ambigu ? null : exact.code;
}

// ---------- Fiches des pays (retour du propriétaire du 17 novembre 2026) ----------

// Décalage horaire en minutes → « UTC+1 », « UTC+5:30 », « UTC−3 » (vrai signe moins), « UTC » pour zéro
export function texteFuseau(minutes) {
  if (!minutes) return 'UTC';
  const absolu = Math.abs(minutes);
  const heures = Math.floor(absolu / 60);
  const reste = absolu % 60;
  return `UTC${minutes < 0 ? '−' : '+'}${heures}${reste ? `:${String(reste).padStart(2, '0')}` : ''}`;
}

// Fuseaux d'un pays : jusqu'à trois, tous ; au-delà, l'étendue (« UTC−10 → UTC+12 ») et leur nombre
export function resumeFuseaux(fuseaux) {
  const tries = [...new Set(fuseaux)].sort((a, b) => a - b);
  if (!tries.length) return { texte: '', nombre: 0 };
  if (tries.length <= 3) return { texte: tries.map(texteFuseau).join(' · '), nombre: tries.length };
  return { texte: `${texteFuseau(tries[0])} → ${texteFuseau(tries[tries.length - 1])}`, nombre: tries.length };
}

// Habitants par km², arrondis (au dixième sous 10)
export function densite(population, superficie) {
  if (!population || !superficie) return null;
  const valeur = population / superficie;
  return valeur < 10 ? Math.round(valeur * 10) / 10 : Math.round(valeur);
}

// « Rejouer mes erreurs » en liste : 10 s par pays oublié, entre 1 min et la durée de la zone
export const dureeListeErreurs = (nombre, zone) => Math.min(DUREES_LISTE[zone] ?? 600, Math.max(60, nombre * 10));

// Question rejouée telle quelle : sans la réponse donnée la première fois
export const questionSeule = ({ reponse, point, distance, ...question }) => question;

// ---------- Fleuves (lot P.4f) ----------
// Point le plus proche d'un fleuve (ses lignes : [[[lng, lat]…]…]) et sa distance en km. Chaque segment est mis à plat
// autour de l'appui (projection équirectangulaire locale), assez juste à l'échelle d'un fleuve ; la distance finale est
// celle du grand cercle. Un appui de l'autre côté de l'antiméridien est ramené de ±360°.
export function plusProcheDuFleuve(point, lignes) {
  const [x0, y0] = point;
  const k = Math.cos((y0 * Math.PI) / 180);
  const plat = ([lng, lat]) => {
    let dx = lng - x0;
    if (dx > 180) dx -= 360;
    if (dx < -180) dx += 360;
    return [dx * k, lat - y0];
  };
  let meilleur = null;
  for (const ligne of lignes) {
    for (let i = 0; i < ligne.length; i += 1) {
      const a = plat(ligne[i]);
      const b = i + 1 < ligne.length ? plat(ligne[i + 1]) : a;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / l2)) : 0;
      const px = a[0] + t * dx;
      const py = a[1] + t * dy;
      const d2 = px * px + py * py;
      if (!meilleur || d2 < meilleur.d2) meilleur = { d2, lng: x0 + px / (k || 1e-9), lat: y0 + py };
    }
  }
  if (!meilleur) return null;
  const position = [((meilleur.lng + 540) % 360) - 180, meilleur.lat];
  return { position, distance: distanceKm(point, position) };
}


// ---------- Forme et Surface (lot P.4c, 1er décembre 2026) ----------
const sansAntimeridien = (lng, lng0) => ((((lng - lng0) % 360) + 540) % 360) - 180 + lng0;
const polygones = (coords) => (typeof coords[0][0][0] === 'number' ? [coords] : coords);

// Aire (km²) et centre d'un anneau, dans un plan local autour de son premier point
function aireAnneau(anneau) {
  const [lng0, lat0] = anneau[0];
  const k = Math.cos((lat0 * Math.PI) / 180) * (Math.PI / 180) * RAYON_TERRE;
  const m = (Math.PI / 180) * RAYON_TERRE;
  let aire = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < anneau.length - 1; i += 1) {
    const x1 = (sansAntimeridien(anneau[i][0], lng0) - lng0) * k;
    const y1 = anneau[i][1] * m;
    const x2 = (sansAntimeridien(anneau[i + 1][0], lng0) - lng0) * k;
    const y2 = anneau[i + 1][1] * m;
    const c = x1 * y2 - x2 * y1;
    aire += c;
    cx += (x1 + x2) * c;
    cy += (y1 + y2) * c;
  }
  if (!aire) return { aire: 0, centre: anneau[0] };
  return { aire: Math.abs(aire / 2), centre: [lng0 + cx / (3 * aire) / k, cy / (3 * aire) / m] };
}

// Les parties d'un pays qu'on reconnaît : la plus grande, les îles proches (moins de 0,8 fois sa taille), et les grandes
// parties (au moins 15 % de sa surface) à moins de 1,5 fois sa taille, jamais au-delà de 2 500 km ; un archipel garde
// tout. Sans ça, le Portugal venait avec les Açores, l'Espagne avec les Canaries, les États-Unis avec Hawaï : le pays
// se réduisait à un point. La Malaisie garde ses deux moitiés.
export const ECART_PARTIES = 2500; // km
export function partiesPrincipales(code, multipolygone) {
  const parties = polygones(multipolygone).map((polygone) => {
    const lngs = polygone[0].map(([x]) => sansAntimeridien(x, polygone[0][0][0]));
    const lats = polygone[0].map(([, y]) => y);
    const taille = distanceKm([Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]);
    return { polygone, taille, ...aireAnneau(polygone[0]) };
  });
  if (ARCHIPELS.has(code) || parties.length < 2) return parties.map((p) => p.polygone);
  const grande = parties.reduce((a, b) => (b.aire > a.aire ? b : a));
  const garder = (p) => {
    if (p === grande) return true;
    const d = distanceKm(p.centre, grande.centre);
    if (d > ECART_PARTIES) return false;
    return d <= 0.8 * grande.taille || (p.aire >= 0.15 * grande.aire && d <= 1.5 * grande.taille);
  };
  return parties.filter(garder).map((p) => p.polygone);
}

// Silhouette d'un pays pour un SVG : plan local centré sur le pays (en km), tournée de `angle` degrés, cadrée au plus
// juste (marge de 12 %) ; `voisins` (contours d'autres pays) se dessinent dans le même plan, et le cadre s'élargit de
// `recul` fois autour du pays ; `cote` (km) impose la taille du cadre, pour dessiner plusieurs pays à la même échelle
// (résumé de Surface). Rend { vue: 'x y l h', chemin, voisins: [chemins], cote (km, celui du pays seul) }
export function dessinSilhouette(parties, { angle = 0, voisins = [], recul = 1, cote: coteImpose = null } = {}) {
  const points = parties.flatMap((p) => p[0]);
  const lng0 = points[0][0];
  const lngs = points.map(([x]) => sansAntimeridien(x, lng0));
  const lats = points.map(([, y]) => y);
  const centre = [(Math.min(...lngs) + Math.max(...lngs)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2];
  const k = Math.cos((centre[1] * Math.PI) / 180) * (Math.PI / 180) * RAYON_TERRE;
  const m = (Math.PI / 180) * RAYON_TERRE;
  const a = (angle * Math.PI) / 180;
  const [ca, sa] = [Math.cos(a), Math.sin(a)];
  const projeter = ([lng, lat]) => {
    const x = (sansAntimeridien(lng, centre[0]) - centre[0]) * k;
    const y = -(lat - centre[1]) * m;
    return [x * ca - y * sa, x * sa + y * ca];
  };
  const nombre = (v) => v.toFixed(1);
  const chemin = (polys) => polys.map((polygone) => polygone.map((anneau) => `M${anneau.map((p) => projeter(p).map(nombre).join(' ')).join('L')}Z`).join('')).join('');
  const projetes = parties.flatMap((p) => p[0].map(projeter));
  const xs = projetes.map(([x]) => x);
  const ys = projetes.map(([, y]) => y);
  const [cx, cy] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  const cote = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1) * 1.12 * recul;
  const cadre = coteImpose ?? cote;
  return {
    vue: [cx - cadre / 2, cy - cadre / 2, cadre, cadre].map(nombre).join(' '),
    chemin: chemin(parties),
    voisins: voisins.map((v) => chemin(polygones(v))),
    cote,
  };
}

// Pays voisins pour l'indice : ceux dont l'emprise touche celle du pays, élargie de `marge` fois sa taille
export function paysAutour(code, pays, marge = 0.6) {
  const cible = pays.find((p) => p.code === code);
  const [o, s, e, n] = cible.emprise;
  const [dx, dy] = [(e - o) * marge, (n - s) * marge];
  return pays.filter((p) => p.code !== code && p.emprise[0] < e + dx && p.emprise[2] > o - dx && p.emprise[1] < n + dy && p.emprise[3] > s - dy).map((p) => p.code);
}

// Questions de Surface : `taille` pays par question (2 : le plus grand ; 5 : à ranger), chacun une fois par partie.
// Jamais deux surfaces trop proches (moins de 12 % d'écart : la question deviendrait une loterie) ; à deux, pas plus
// de quatre fois d'écart, sinon la réponse saute aux yeux. pays : [{ code, superficie }]
export const ECART_SURFACE_MIN = 1.12;
export const ECART_SURFACE_MAX = 4;
const rapport = (a, b) => Math.max(a.superficie, b.superficie) / Math.min(a.superficie, b.superficie);
export function questionsSurface(pays, nombre, { taille = 2, aleatoire = Math.random } = {}) {
  const restants = melanger(pays, aleatoire);
  const questions = [];
  while (questions.length < nombre && restants.length >= taille) {
    const groupe = [restants.shift()];
    for (let i = 0; i < restants.length && groupe.length < taille; i += 1) {
      const p = restants[i];
      const tropLoin = taille === 2 && rapport(groupe[0], p) > ECART_SURFACE_MAX;
      if (!tropLoin && groupe.every((g) => rapport(g, p) >= ECART_SURFACE_MIN)) {
        groupe.push(p);
        restants.splice(i, 1);
        i -= 1;
      }
    }
    if (groupe.length === taille) questions.push(groupe.map((p) => p.code));
  }
  return questions;
}

// Les codes du plus petit au plus grand
export const ordreSurface = (codes, superficie) => [...codes].sort((a, b) => superficie(a) - superficie(b));

// Déplace un contour sur la sphère, de `de` vers `vers` ([lng, lat]), à sa vraie taille : rotation autour de l'axe
// perpendiculaire aux deux points (le Groenland posé sur l'Afrique garde sa surface, pas sa taille de Mercator)
export function deplacerSurSphere(multipolygone, de, vers) {
  const vecteur = ([lng, lat]) => {
    const [l, p] = [(lng * Math.PI) / 180, (lat * Math.PI) / 180];
    return [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)];
  };
  const a = vecteur(de);
  const b = vecteur(vers);
  let axe = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const sin = Math.hypot(...axe);
  const cos = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  if (sin < 1e-12) return polygones(multipolygone);
  axe = axe.map((v) => v / sin);
  const tourner = (point) => {
    const v = vecteur(point);
    const croix = [axe[1] * v[2] - axe[2] * v[1], axe[2] * v[0] - axe[0] * v[2], axe[0] * v[1] - axe[1] * v[0]];
    const scal = axe[0] * v[0] + axe[1] * v[1] + axe[2] * v[2];
    const r = [0, 1, 2].map((i) => v[i] * cos + croix[i] * sin + axe[i] * scal * (1 - cos));
    return [(Math.atan2(r[1], r[0]) * 180) / Math.PI, (Math.asin(Math.max(-1, Math.min(1, r[2]))) * 180) / Math.PI];
  };
  // Longitudes d'un seul tenant dans chaque anneau, pour que MapLibre ne trace pas un trait autour du monde
  return polygones(multipolygone).map((polygone) => polygone.map((anneau) => {
    let precedent = null;
    return anneau.map((point) => {
      const [lng, lat] = tourner(point);
      const suivi = precedent === null ? lng : sansAntimeridien(lng, precedent);
      precedent = suivi;
      return [suivi, lat];
    });
  }));
}
