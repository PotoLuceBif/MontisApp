// Relais Vercel des webcams (lot 4.4) : l'API Windy Webcams exige une clé, qui reste ici (variable
// WINDY_WEBCAMS_CLE, jamais envoyée au navigateur). Réponses réduites à ce dont l'appli a besoin et gardées
// 10 minutes par le réseau de Vercel : une même tuile ne coûte qu'une demande à Windy pour tous les utilisateurs.
// Appels :
//   /api/webcams?tuile=z/x/y           groupes de webcams d'une tuile (carte)
//   /api/webcams?pres=lat,lng&km=10    webcams autour d'un point (fiches), 50 au plus
//   langue : &lang=fr|en
// Images : liens de Windy (imgproxy.windy.com), aperçu de 400 px au plus en formule gratuite.
import { empriseTuile, lireWebcam, ZOOM_MAX, ZOOM_MIN } from '../src/webcams-calcul.js';

const API = 'https://api.windy.com/webcams/api/v3';
const DELAI = 12000;

async function windy(chemin, params) {
  const cle = process.env.WINDY_WEBCAMS_CLE;
  if (!cle) {
    const erreur = new Error('Clé Windy absente');
    erreur.statut = 503;
    throw erreur;
  }
  const demander = () => fetch(`${API}${chemin}?${params}`, {
    headers: { 'x-windy-api-key': cle },
    signal: AbortSignal.timeout(DELAI),
  });
  // Une coupure passagère (« fetch failed ») : un second essai
  const reponse = await demander().catch((erreur) => {
    if (erreur.name === 'TimeoutError') throw erreur;
    return demander();
  });
  if (!reponse.ok) {
    const erreur = new Error(`Windy : ${reponse.status}`);
    erreur.statut = reponse.status === 429 ? 429 : 502;
    throw erreur;
  }
  return reponse.json();
}

export default async function webcams(req, res) {
  const params = new URL(req.url, 'http://montis').searchParams;
  const lang = params.get('lang') === 'en' ? 'en' : 'fr';
  const envoyer = (statut, corps, cache) => {
    res.statusCode = statut;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', cache);
    res.end(JSON.stringify(corps));
  };
  try {
    const tuile = /^(\d{1,2})\/(\d+)\/(\d+)$/.exec(params.get('tuile') ?? '');
    if (tuile) {
      const [z, x, y] = tuile.slice(1).map(Number);
      if (z < ZOOM_MIN || z > ZOOM_MAX || x >= 2 ** z || y >= 2 ** z) return envoyer(400, { erreur: 'Tuile hors limites.' }, 'public, s-maxage=86400');
      const e = empriseTuile(z, x, y);
      const r = await windy('/map/clusters', new URLSearchParams({
        northLat: e.nord.toFixed(6), southLat: e.sud.toFixed(6), eastLon: e.est.toFixed(6), westLon: e.ouest.toFixed(6),
        zoom: String(z), include: 'location,images,urls,player', lang,
      }));
      const liste = (Array.isArray(r) ? r : []).map(lireWebcam).filter(Boolean);
      return envoyer(200, { webcams: liste }, 'public, max-age=300, s-maxage=600, stale-while-revalidate=1800');
    }
    const pres = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(params.get('pres') ?? '');
    if (pres) {
      const [lat, lng] = [Number(pres[1]), Number(pres[2])];
      const km = Math.max(1, Math.min(50, Number(params.get('km')) || 10));
      if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return envoyer(400, { erreur: 'Position hors limites.' }, 'public, s-maxage=86400');
      // Position arrondie au centième (1 km) : des demandes voisines partagent la même réponse gardée
      const r = await windy('/webcams', new URLSearchParams({
        nearby: `${lat.toFixed(2)},${lng.toFixed(2)},${km}`, limit: '50', include: 'location,images,urls,player', lang,
      }));
      const liste = (r?.webcams ?? []).map(lireWebcam).filter(Boolean);
      return envoyer(200, { webcams: liste }, 'public, max-age=300, s-maxage=600, stale-while-revalidate=1800');
    }
    return envoyer(400, { erreur: 'Paramètre tuile=z/x/y ou pres=lat,lng attendu.' }, 'public, s-maxage=86400');
  } catch (erreur) {
    console.error('Relais des webcams :', erreur.message);
    const statut = erreur.statut ?? (erreur.name === 'TimeoutError' ? 504 : 502);
    envoyer(statut, { erreur: statut === 503 ? 'Webcams non configurées.' : 'Windy ne répond pas pour l’instant.' }, 'public, s-maxage=60');
  }
}
