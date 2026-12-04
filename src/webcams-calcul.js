// Calculs purs des webcams (lot 4.4) : communs au relais api/webcams.js (lecture des réponses de Windy) et à
// l'appli (tuiles de la vue, âge de l'image, webcams autour d'un point). Testés.
import { tuilesVue } from './points-utiles-calcul.js';

const RAD = Math.PI / 180;

// Groupes de Windy : la vue se demande par tuiles (une emprise par tuile, gardée par Vercel et partagée par tous).
// Windy exige une emprise de hauteur au plus 360 / 2^zoom degrés : celle d'une tuile du même zoom.
export const ZOOM_MIN = 4;
export const ZOOM_MAX = 18;
export const zoomTuiles = (zoomCarte) => Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.floor(zoomCarte)));

// Emprise d'une tuile z/x/y en degrés
export function empriseTuile(z, x, y) {
  const n = 2 ** z;
  const lat = (k) => Math.atan(Math.sinh(Math.PI * (1 - (2 * k) / n))) / RAD;
  return { ouest: (x / n) * 360 - 180, est: ((x + 1) / n) * 360 - 180, nord: lat(y), sud: lat(y + 1) };
}

// Tuiles à demander pour la vue (les plus proches du centre d'abord)
export function tuilesWebcams(bornes, zoomCarte, centre, max = 12) {
  return tuilesVue(bornes, zoomTuiles(zoomCarte), centre, max);
}

// Une webcam de Windy (v3) réduite à ce dont l'appli a besoin ; null si elle n'a pas de position
export function lireWebcam(w) {
  const lat = Number(w?.location?.latitude);
  const lng = Number(w?.location?.longitude);
  if (!w || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const image = w.images?.current ?? {};
  const jour = w.images?.daylight ?? {};
  return {
    id: String(w.webcamId),
    titre: String(w.title ?? '').trim(),
    lat,
    lng,
    ville: w.location?.city ?? '',
    pays: w.location?.country ?? '',
    maj: w.lastUpdatedOn ?? null,
    active: w.status === 'active',
    n: Number.isFinite(w.clusterSize) ? w.clusterSize : 1,
    vignette: image.thumbnail ?? null,
    apercu: image.preview ?? null,
    apercuJour: jour.preview ?? null,
    lien: w.urls?.detail ?? `https://windy.com/webcams/${w.webcamId}`,
    lecteur: w.player?.day ?? null,
  };
}

// Titre sans le nom de la ville en tête (« Chamonix-Mont-Blanc › Nord-ouest: Place Balmat » → « Nord-ouest: Place
// Balmat »), puisque la ville est écrite dessous ; le titre entier s'il ne reste rien
export function titreCourt({ titre, ville }) {
  const sans = titre.replace(/^[^›:]+›\s*/, '').replace(new RegExp(`^${ville.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:\\s*`, 'i'), '');
  return sans.trim() || titre;
}

// Âge de la dernière image : { minutes, etat } ; etat « direct » (moins d'une heure), « ancienne » (moins d'un jour),
// « perimee » (au-delà : jamais présentée comme actuelle)
export function ageImage(maj, maintenant = Date.now()) {
  const t = Date.parse(maj);
  if (!Number.isFinite(t)) return { minutes: null, etat: 'perimee' };
  const minutes = Math.max(0, Math.round((maintenant - t) / 60000));
  return { minutes, etat: minutes < 60 ? 'direct' : minutes < 24 * 60 ? 'ancienne' : 'perimee' };
}

// Distance en km
export function distanceKm(a, b) {
  const dLat = (b.lat - a.lat) * RAD;
  const dLng = (b.lng - a.lng) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Webcams autour d'un point, les plus proches d'abord, chacune avec sa distance (km) ; les périmées à la fin
export function webcamsAutour(webcams, point, maintenant = Date.now()) {
  const rang = { direct: 0, ancienne: 1, perimee: 2 };
  return webcams
    .map((w) => ({ ...w, distance: distanceKm(point, w), age: ageImage(w.maj, maintenant) }))
    .sort((a, b) => (rang[a.age.etat] === 2) - (rang[b.age.etat] === 2) || a.distance - b.distance);
}
