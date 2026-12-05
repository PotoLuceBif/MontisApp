// Données du panorama : sommets lus dans les tuiles vectorielles du fond Montis (les mêmes que la carte,
// donc gardées par le service worker dans les zones hors ligne), relief lu dans les tuiles Terrain.
// Plusieurs zooms : les tuiles proches donnent les petits sommets, les lointaines seulement les grands
// (OpenMapTiles ne garde qu'environ 80 sommets par tuile).
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { requete, erreurHttp } from './requete.js';
import { pixelMonde, taillePixel } from './point-calcul.js';
import { lecteur, interpoler } from './relief-donnees.js';
import { langue } from './preferences.js';
import { dedoublonner, directionVers, poidsZones } from './panorama-calcul.js';

// m : jusqu'où on cherche (4 décembre 2026 : de 100 à 250 km, le Mont-Blanc se voit du Jura par temps clair) ; au-delà
// de 100 km, seuls les grands sommets (SOMMET_LOINTAIN) et un relief grossier (zoom 7)
export const DISTANCE_MAX = 250000;
export const PROCHE = 100000;
const SOMMET_LOINTAIN = 2000; // m d'altitude au moins, au-delà de PROCHE

const ZONES_SOMMETS = [
  { rayon: 5000, z: 12 },
  { rayon: 25000, z: 10 },
  { rayon: PROCHE, z: 8 },
  { rayon: DISTANCE_MAX, z: 7 },
];
// Près de soi, au zoom 13 comme l'altitude du point (demande du propriétaire du 3 décembre 2026) : au zoom 12, lissé,
// le relief autour passait 10 à 15 m au-dessus du sol d'une ville au pied d'une pente, et les yeux, posés au-dessus de
// lui, regardaient de trop haut
const ZONES_RELIEF = [
  { rayon: 2000, z: 13 },
  { rayon: 6000, z: 12 },
  { rayon: 25000, z: 10 },
  { rayon: PROCHE, z: 9 },
  { rayon: DISTANCE_MAX, z: 7 },
];

// Tuiles d'un zoom qui couvrent un carré de `rayon` m autour du point
function tuilesAutour({ lng, lat }, rayon, z) {
  const dLat = rayon / 111320;
  const dLng = rayon / (111320 * Math.cos((lat * Math.PI) / 180));
  const a = pixelMonde(lng - dLng, lat + dLat, z);
  const b = pixelMonde(lng + dLng, lat - dLat, z);
  const n = 2 ** z;
  const tuiles = [];
  for (let y = Math.max(0, Math.floor(a.y / 256)); y <= Math.min(n - 1, Math.floor(b.y / 256)); y += 1) {
    for (let x = Math.floor(a.x / 256); x <= Math.floor(b.x / 256); x += 1) tuiles.push({ z, x: ((x % n) + n) % n, y });
  }
  return { tuiles, a, b };
}

// Nom dans la langue de l'appli, majuscule en tête (OSM écrit « aiguille du Midi » en français)
function nomSommet(p) {
  const nom = p[`name:${langue()}`] || p.name_int || p.name;
  return nom ? nom.charAt(0).toUpperCase() + nom.slice(1) : null;
}

async function sommetsTuile(modele, { z, x, y }, signal) {
  const reponse = await requete(modele.replace('{z}', z).replace('{x}', x).replace('{y}', y), { signal });
  if (!reponse.ok) throw erreurHttp(reponse);
  const tuile = new VectorTile(new PbfReader(new Uint8Array(await reponse.arrayBuffer())));
  const couche = tuile.layers.mountain_peak;
  const sommets = [];
  for (let i = 0; i < (couche?.length ?? 0); i += 1) {
    const objet = couche.feature(i);
    const p = objet.properties;
    if (p.class !== 'peak' && p.class !== 'volcano') continue;
    const nom = nomSommet(p);
    if (!nom) continue;
    const [lng, lat] = objet.toGeoJSON(x, y, z).geometry.coordinates;
    sommets.push({ nom, lng, lat, altitude: Number.isFinite(p.ele) ? p.ele : null, id: objet.id });
  }
  return sommets;
}

// Sommets nommés à moins de DISTANCE_MAX. Une tuile qui échoue est sautée ; toutes : erreur.
export async function chargerSommets(depuis, modele, signal) {
  const demandes = [];
  for (const { rayon, z } of ZONES_SOMMETS) {
    for (const tuile of tuilesAutour(depuis, rayon, z).tuiles) demandes.push(sommetsTuile(modele, tuile, signal));
  }
  const resultats = await Promise.allSettled(demandes);
  if (signal?.aborted) throw new DOMException('annulé', 'AbortError');
  const recus = resultats.filter((r) => r.status === 'fulfilled');
  if (!recus.length) throw resultats[0].reason;
  return {
    sommets: dedoublonner(recus.flatMap((r) => r.value))
      .filter((s) => {
        const d = directionVers(depuis, s).distance;
        return d <= PROCHE || (d <= DISTANCE_MAX && s.altitude >= SOMMET_LOINTAIN);
      }),
    incomplet: recus.length < resultats.length,
  };
}

// Lecteur d'altitude (lng, lat, distance à l'observateur) : tuile fine près de soi, plus grossière au loin, en fondu
// d'une précision à l'autre (poidsZones). `lire.pixel(distance)` : taille d'un pixel du relief lu là, en m.
const RAYONS_RELIEF = ZONES_RELIEF.map((z) => z.rayon);
export async function chargerRelief(depuis) {
  const zones = await Promise.all(
    ZONES_RELIEF.map(async ({ rayon, z }, i) => {
      // Une zone lit aussi la bande de fondu vers la suivante : son carré couvre déjà tout son rayon
      const { a, b } = tuilesAutour(depuis, rayon, z);
      return { rayon, z, i, pixel: taillePixel(depuis.lat, z), lire: await lecteur(z, Math.floor(a.x), Math.floor(a.y), Math.ceil(b.x), Math.ceil(b.y)) };
    })
  );
  const altitudeZone = (zone, lng, lat) => {
    const { x, y } = pixelMonde(lng, lat, zone.z);
    return interpoler(zone.lire, x, y);
  };
  const lire = (lng, lat, distance) => poidsZones(distance, RAYONS_RELIEF)
    .reduce((total, { zone, poids }) => total + poids * altitudeZone(zones[zone], lng, lat), 0);
  lire.pixel = (distance) => zones[poidsZones(distance, RAYONS_RELIEF)[0].zone].pixel;
  return lire;
}
