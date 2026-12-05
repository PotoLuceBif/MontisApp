// Jeu Espace (5 décembre 2026, demande du propriétaire) : la Lune et ses lieux à connaître, les planètes du système
// solaire, en trois niveaux. Calculs purs, testés : lieux par niveau, points selon la distance, tirages, choix,
// critères pour ranger les planètes.
import { SITES_ALUNISSAGE } from './lune-visite-calcul.js';

export const NIVEAUX = ['decouverte', 'explorateur', 'expert'];
const RAYON_LUNE = 1737.4; // km
const RAD = Math.PI / 180;

// Lieux de la Lune à connaître, par niveau (noms latins du gazetteer de l'IAU ; position et taille lues dans
// /data/lune/noms.json). Découverte : les grandes taches qu'on voit à l'œil nu et les deux cratères les plus
// brillants ; Explorateur : le reste de la face visible ; Expert : la face cachée et les pôles.
export const LIEUX_LUNE = {
  decouverte: [
    'Mare Tranquillitatis', 'Mare Serenitatis', 'Mare Imbrium', 'Oceanus Procellarum', 'Mare Crisium',
    'Mare Fecunditatis', 'Mare Nubium', 'Mare Frigoris', 'Tycho', 'Copernicus',
  ],
  explorateur: [
    'Mare Nectaris', 'Mare Humorum', 'Mare Vaporum', 'Mare Cognitum', 'Sinus Iridum', 'Kepler', 'Aristarchus',
    'Plato', 'Clavius', 'Montes Apenninus', 'Montes Alpes', 'Grimaldi', 'Langrenus', 'Ptolemaeus', 'Archimedes',
    'Theophilus', 'Petavius', 'Rupes Recta',
  ],
  expert: [
    'Mare Moscoviense', 'Mare Orientale', 'Tsiolkovskiy', 'Korolev', 'Hertzsprung', 'Apollo', 'Mare Ingenii',
    'Shackleton', 'Schrödinger', 'Daedalus', 'Mare Smythii', 'Mare Australe', 'Gagarin', 'Von Kármán',
    'Mare Marginis', 'Mare Humboldtianum',
  ],
};

// Sites d'alunissage par niveau : Apollo 11 pour tous, les autres Apollo ensuite, puis le reste
const NIVEAU_SITE = (site) => (site.id === 'apollo-11' ? 'decouverte' : site.equipage ? 'explorateur' : 'expert');

// Lieux jouables : { id, latin, sorte ('lieu' ou 'site'), lng, lat, rayon (km), niveau } pour un niveau et un thème
// (`lieux`, `missions` ou `tout`). Un niveau comprend ceux d'avant. `noms` : liste du gazetteer
// ([nom, code, diamètre, lng, lat, origine]).
export function lieuxDuJeu(noms, niveau, theme = 'tout') {
  const rang = NIVEAUX.indexOf(niveau);
  const parNom = new Map(noms.map((n) => [n[0], n]));
  const liste = [];
  if (theme !== 'missions') {
    NIVEAUX.slice(0, rang + 1).forEach((n) => {
      for (const latin of LIEUX_LUNE[n]) {
        const entree = parNom.get(latin);
        if (!entree) continue;
        liste.push({ id: latin, latin, sorte: 'lieu', code: entree[1], lng: entree[3], lat: entree[4], rayon: entree[2] / 2, niveau: n });
      }
    });
  }
  if (theme !== 'lieux') {
    for (const site of SITES_ALUNISSAGE) {
      const n = NIVEAU_SITE(site);
      if (NIVEAUX.indexOf(n) > rang) continue;
      liste.push({ id: site.id, nom: site.nom, date: site.date, sorte: 'site', lng: site.lng, lat: site.lat, rayon: 0, niveau: n, equipage: !!site.equipage });
    }
  }
  return liste;
}

// Distance sur la Lune (km)
export function distanceLune(a, b) {
  const dLat = (b.lat - a.lat) * RAD;
  const dLng = (b.lng - a.lng) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * RAYON_LUNE * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Points d'une réponse « Où est-ce ? » (0 à 100) : dans le lieu (ou à moins de `prise` km d'un site), 100 ; au-delà,
// ils baissent jusqu'à 0 à `portee` km du bord. Plus le niveau monte, plus il faut être précis.
const TOLERANCES = {
  decouverte: { prise: 60, portee: 900 },
  explorateur: { prise: 40, portee: 600 },
  expert: { prise: 25, portee: 400 },
};
export function pointsOu(distance, lieu, niveau) {
  const { prise, portee } = TOLERANCES[niveau] ?? TOLERANCES.decouverte;
  const bord = Math.max(lieu.rayon ?? 0, prise);
  if (distance <= bord) return 100;
  return Math.max(0, Math.round(100 * (1 - (distance - bord) / portee)));
}
// Mot qui accompagne les points
export const appreciation = (points) => (points >= 100 ? 'parfait' : points >= 70 ? 'proche' : points >= 40 ? 'moyen' : points > 0 ? 'loin' : 'rate');

// Générateur pseudo-aléatoire (pour des tests stables) ; Math.random par défaut
export const melanger = (liste, hasard = Math.random) => {
  const copie = [...liste];
  for (let i = copie.length - 1; i > 0; i -= 1) {
    const j = Math.floor(hasard() * (i + 1));
    [copie[i], copie[j]] = [copie[j], copie[i]];
  }
  return copie;
};

// Questions d'une partie : `nombre` lieux, d'abord ceux du niveau choisi (au moins 60 %), le reste des niveaux
// d'avant ; jamais deux fois le même
export function tirerQuestions(lieux, niveau, nombre = 10, hasard = Math.random) {
  const duNiveau = melanger(lieux.filter((l) => l.niveau === niveau), hasard);
  const avant = melanger(lieux.filter((l) => l.niveau !== niveau), hasard);
  const part = Math.min(duNiveau.length, Math.max(Math.ceil(nombre * 0.6), nombre - avant.length));
  return melanger([...duNiveau.slice(0, part), ...avant.slice(0, nombre - part)], hasard).slice(0, nombre);
}

// Quatre choix pour « Quel est ce lieu ? » : la bonne réponse et trois autres de la même sorte si possible
export function choixLieu(bonne, lieux, hasard = Math.random, nombre = 4) {
  const memeSorte = lieux.filter((l) => l.id !== bonne.id && l.sorte === bonne.sorte);
  const autres = lieux.filter((l) => l.id !== bonne.id && l.sorte !== bonne.sorte);
  const leurres = [...melanger(memeSorte, hasard), ...melanger(autres, hasard)].slice(0, nombre - 1);
  return melanger([bonne, ...leurres], hasard);
}

// ---------- Planètes ----------
export const PLANETES_JEU = ['mercure', 'venus', 'mars', 'jupiter', 'saturne', 'uranus', 'neptune'];
// Valeurs pour ranger : diamètre (km), distance moyenne au soleil (ua), durée de l'année (jours terrestres),
// lunes connues, durée du jour solaire (heures). Mêmes valeurs que les fiches des planètes (planetes-calcul.js).
export const DONNEES_PLANETES = {
  mercure: { taille: 4879, distance: 0.387, annee: 87.97, lunes: 0, jour: 4222.6 },
  venus: { taille: 12104, distance: 0.723, annee: 224.7, lunes: 0, jour: 2802 },
  mars: { taille: 6779, distance: 1.524, annee: 687, lunes: 2, jour: 24.66 },
  jupiter: { taille: 139820, distance: 5.203, annee: 4333, lunes: 97, jour: 9.93 },
  saturne: { taille: 116460, distance: 9.537, annee: 10759, lunes: 274, jour: 10.66 },
  uranus: { taille: 50724, distance: 19.19, annee: 30687, lunes: 29, jour: 17.24 },
  neptune: { taille: 49244, distance: 30.07, annee: 60190, lunes: 16, jour: 16.11 },
};
// Critères proposés à chaque niveau, et nombre de planètes à ranger
export const RANGER = {
  decouverte: { criteres: ['taille', 'distance'], nombre: 3 },
  explorateur: { criteres: ['taille', 'distance', 'annee'], nombre: 4 },
  expert: { criteres: ['taille', 'distance', 'annee', 'lunes', 'jour'], nombre: 5 },
};

// Une manche de « Ranger » : `nombre` planètes dont les valeurs diffèrent assez pour qu'on puisse les départager
// (Uranus et Neptune ont presque la même taille ; Mercure et Vénus n'ont pas de lune)
export function mancheRanger(critere, nombre, hasard = Math.random) {
  for (let essai = 0; essai < 50; essai += 1) {
    const planetes = melanger(PLANETES_JEU, hasard).slice(0, nombre);
    const valeurs = planetes.map((p) => DONNEES_PLANETES[p][critere]).sort((a, b) => a - b);
    const distinctes = valeurs.every((v, i) => i === 0 || v > valeurs[i - 1] * 1.06);
    if (distinctes) return { critere, planetes };
  }
  return { critere, planetes: melanger(PLANETES_JEU, hasard).slice(0, nombre) };
}
// Ordre juste (de la plus petite valeur à la plus grande)
export const ordreJuste = ({ critere, planetes }) => [...planetes].sort((a, b) => DONNEES_PLANETES[a][critere] - DONNEES_PLANETES[b][critere]);
// Points d'un rangement : la part des planètes à la bonne place (0 à 100)
export function pointsRanger(manche, ordre) {
  const juste = ordreJuste(manche);
  const bien = ordre.filter((p, i) => p === juste[i]).length;
  return Math.round((100 * bien) / juste.length);
}

// Nombre de questions par jeu
export const LONGUEURS = { ou: 10, quel: 10, planete: 7, ranger: 5 };

// Contour d'un lieu sur la Lune : cercle de `rayon` km autour de (lng, lat), en `n` points (fermé), pour la carte
export function cercleLune(lng, lat, rayon, n = 64) {
  const d = rayon / RAYON_LUNE;
  const p1 = lat * RAD;
  const l1 = lng * RAD;
  const points = [];
  for (let k = 0; k <= n; k += 1) {
    const cap = (k / n) * 2 * Math.PI;
    const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(cap));
    const l2 = l1 + Math.atan2(Math.sin(cap) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
    points.push([Math.round((((l2 / RAD + 540) % 360) - 180) * 1000) / 1000, Math.round((p2 / RAD) * 1000) / 1000]);
  }
  return points;
}
