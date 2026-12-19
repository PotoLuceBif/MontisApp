// Carte de pression (lot 4.6, onglet Météo) : pression au niveau de la mer en couleurs (bleus des dépressions,
// rouges des anticyclones), isobares tous les 4 hPa avec leur valeur, centres D et A, curseur des heures et
// pastille, comme le radar. Une demande par heure au relais /api/pression (GFS de la NOAA, 0,5°, toute la Terre).
// Chargé à la première ouverture.
import { addProtocol } from 'maplibre-gl';
import { creerPastilleCouche } from './couches-actives.js';
import { REPERE_CALQUES } from './style-montis.js';
import { POLICE, POLICE_GRAS } from './polices.js';
import {
  BORNES_LEGENDE, ECHELLE_PRESSION, NORMALE, centresPression, champLisse, isobares, pixelsPression, pressionAu,
} from './pression-calcul.js';
import { auRetourDuReseau, estHorsLigne } from './hors-ligne.js';
import { messageErreur, requete } from './requete.js';
import { surPreferences } from './preferences.js';
import { heureCourte, nomJour, poser, t, ta, ti, tt } from './i18n.js';
import { creerAide } from './aide.js';
import { fixerPleinJour } from './heure-espace.js';
import { lire } from './reglages.js';

const RELAIS = '/api/pression?v=1';
const PROTOCOLE = 'montis-pression';
const SOURCE = 'pression';
const ISOBARES = 'pression-isobares';
const NOMS = 'pression-isobares-noms';
const CENTRES = 'pression-centres';
const ECHEANCE_MAX = 72;
const PAS_ECHEANCE = 3;
const DELAI_CURSEUR = 300;
const DELAI_REQUETE = 30000;
const HEURES_GARDEES = 8;
const ZOOM_MAX = 8; // la pression varie lentement : au-delà, la tuile est simplement agrandie
const OPACITE = 0.45;
const ZOOM_CONTINENT = 3.6; // à l'ouverture, recul jusqu'à voir tout un continent : les systèmes font des milliers de km
const INTERVALLE_LECTURE = 1100; // ms par pas de 3 h
// Frontières plus marquées le temps de la carte : on se repère dans les couleurs
const FRONTIERES = { 'line-opacity': 0.85, 'line-width': ['interpolate', ['linear'], ['zoom'], 2, 0.8, 6, 1.2] };
const HEURE = 3600000;
const BLEU_D = '#1f5fd1';
const ROUGE_A = '#d63a2f';

const deux = (n) => String(n).padStart(2, '0');
const cleHeure = (instant) => {
  const d = new Date(instant);
  return `${d.getUTCFullYear()}-${deux(d.getUTCMonth() + 1)}-${deux(d.getUTCDate())}T${deux(d.getUTCHours())}`;
};
const rgb = (c) => `rgb(${c.join(', ')})`;
const DEGRADE = (() => {
  const [bas, haut] = [ECHELLE_PRESSION[0][0], ECHELLE_PRESSION[ECHELLE_PRESSION.length - 1][0]];
  return `linear-gradient(to right, ${ECHELLE_PRESSION.map(([hpa, c]) => `${rgb(c)} ${(((hpa - bas) / (haut - bas)) * 100).toFixed(1)}%`).join(', ')})`;
})();
const position = (hpa) => {
  const [bas, haut] = [ECHELLE_PRESSION[0][0], ECHELLE_PRESSION[ECHELLE_PRESSION.length - 1][0]];
  return ((hpa - bas) / (haut - bas)) * 100;
};
const MINI = () => `<span class="mini-pression" style="background: ${DEGRADE}"></span>`;
const nombre = (n) => new Intl.NumberFormat('fr-FR').format(n).replace(/ /g, ' ');

function libelleHeure(instant) {
  const date = new Date(instant);
  const heure = heureCourte(date);
  const jour = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const auj = new Date();
  const ecart = Math.round((jour - new Date(auj.getFullYear(), auj.getMonth(), auj.getDate())) / 86400000);
  if (ecart === 0) return { long: t('vent.aujourdhui-heure', { heure }), court: heure };
  if (ecart === 1) return { long: t('vent.demain-heure', { heure }), court: `${nomJour(date, 'short')} ${heure}` };
  return { long: t('vent.jour-heure', { jour: nomJour(date), heure }), court: `${nomJour(date, 'short')} ${heure}` };
}

export function creerPression(map) {
  const panneau = document.createElement('div');
  panneau.className = 'pression';
  panneau.innerHTML = `
    <div class="vent-temps garde-reduit">
      <div class="vent-temps-heure"><strong data-pression-heure>—</strong><span data-pression-ecart></span></div>
      <button type="button" class="pression-lecture-bouton"></button>
      <input class="vent-temps-curseur" type="range" min="0" max="${ECHEANCE_MAX}" step="${PAS_ECHEANCE}" value="0" ${ta('aria-label', 'vent.echeance')}>
      <div class="vent-temps-reperes" aria-hidden="true">${tt('vent.maintenant')}<span>+24 h</span><span>+48 h</span><span>+72 h</span></div>
    </div>
    <div class="pression-legende">
      <span class="pression-legende-titre" ${ti('pression.legende')}>${t('pression.legende')}</span>
      <div class="pression-degrade" style="background: ${DEGRADE}"></div>
      <div class="pression-bornes">${BORNES_LEGENDE.map((hpa) => `<span style="left: ${position(hpa).toFixed(1)}%">${hpa}</span>`).join('')}</div>
      <div class="pression-cles">
        <span><b style="color: ${BLEU_D}">${tt('pression.lettre-D')}</b> ${tt('pression.depression')}</span>
        <span><b style="color: ${ROUGE_A}">${tt('pression.lettre-A')}</b> ${tt('pression.anticyclone')}</span>
      </div>
    </div>
    <p class="pression-lecture" aria-live="polite"></p>
    <p class="pression-statut" role="status" aria-live="polite"></p>
    <p class="vent-source" ${ti('pression.source')}>${t('pression.source')}</p>
  `;
  const aide = creerAide('pression');
  const titre = panneau.querySelector('.pression-legende-titre');
  const ligneTitre = document.createElement('div');
  ligneTitre.className = 'aide-ligne';
  titre.before(ligneTitre);
  ligneTitre.append(titre, aide.bouton);
  panneau.querySelector('.pression-legende').after(aide.bulle);
  const curseur = panneau.querySelector('.vent-temps-curseur');
  const heureTexte = panneau.querySelector('[data-pression-heure]');
  const ecartTexte = panneau.querySelector('[data-pression-ecart]');
  const lecture = panneau.querySelector('.pression-lecture');
  const statut = panneau.querySelector('.pression-statut');
  const boutonLecture = panneau.querySelector('.pression-lecture-bouton');

  const cartes = new Map(); // heure (UTC) → promesse de { grille, codes }
  let actif = false;
  let fermeture = null;
  let affichee = null;
  let cleAffichee = null;
  let demande = 0;
  let minuteur = null;
  let erreur = false;
  let lectureEnCours = null;
  let frontieresAvant = null;

  // Lecture : les heures défilent de 3 en 3 jusqu'à +72 h, pour voir les systèmes se déplacer ; l'heure suivante est
  // demandée pendant qu'on regarde celle-ci
  function majBoutonLecture() {
    const enCours = lectureEnCours !== null;
    boutonLecture.innerHTML = enCours
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg><span></span>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5-11-6.5Z"/></svg><span></span>';
    poser(boutonLecture.querySelector('span'), enCours ? 'radar.pause' : 'pression.lecture');
    boutonLecture.setAttribute('aria-pressed', String(enCours));
  }
  function arreterLecture() {
    clearTimeout(lectureEnCours);
    lectureEnCours = null;
    majBoutonLecture();
  }
  function pasSuivant() {
    if (!actif) return arreterLecture();
    if (Number(curseur.value) >= ECHEANCE_MAX) return arreterLecture();
    curseur.value = String(Number(curseur.value) + PAS_ECHEANCE);
    afficherEcheance();
    void afficher().then(() => {
      if (lectureEnCours === null) return;
      const suivante = Number(curseur.value) + PAS_ECHEANCE;
      if (suivante <= ECHEANCE_MAX) chargerCarte(cleHeure(Math.ceil(Date.now() / HEURE) * HEURE + suivante * HEURE)).catch(() => {});
      lectureEnCours = setTimeout(pasSuivant, INTERVALLE_LECTURE);
    });
  }
  boutonLecture.addEventListener('click', () => {
    if (lectureEnCours !== null) return arreterLecture();
    if (Number(curseur.value) >= ECHEANCE_MAX) {
      curseur.value = '0';
      afficherEcheance();
    }
    lectureEnCours = setTimeout(pasSuivant, 0);
    majBoutonLecture();
  });
  majBoutonLecture();

  function marquerFrontieres(oui) {
    if (!map.getLayer('montis-frontieres')) return;
    if (oui && !frontieresAvant) {
      frontieresAvant = Object.fromEntries(Object.keys(FRONTIERES).map((p) => [p, map.getPaintProperty('montis-frontieres', p)]));
      Object.entries(FRONTIERES).forEach(([p, v]) => map.setPaintProperty('montis-frontieres', p, v));
    } else if (!oui && frontieresAvant) {
      Object.entries(frontieresAvant).forEach(([p, v]) => map.setPaintProperty('montis-frontieres', p, v));
      frontieresAvant = null;
    }
  }

  addProtocol(PROTOCOLE, async ({ url }) => {
    const [, cle, z, x, y] = url.match(/^[\w-]+:\/\/([\dT-]+)\/(\d+)\/(\d+)\/(\d+)/);
    const { grille, codes } = await chargerCarte(cle);
    const pixels = pixelsPression(grille, codes, Number(z), Number(x), Number(y));
    return { data: await createImageBitmap(new ImageData(pixels, 256, 256)) };
  });

  const pastille = creerPastilleCouche({
    ordre: 3,
    nom: () => (erreur ? t('pression.court-erreur') : t('pression.court-heure', { heure: libelleHeure(instantAffiche()).court })),
    legende: MINI,
    // Utile surtout de loin (toute l'Europe, la Terre) : le mode espace ne l'éteint pas
    filtre: false,
    onOuvrir: () => window.dispatchEvent(new CustomEvent('montis:ouvrir-module', { detail: { categorie: 'meteo', module: 'radar', section: 'pression' } })),
    onRetirer: () => fermeture?.(),
  });

  // Échéance 0 : la prochaine heure entière
  const instantAffiche = () => Math.ceil(Date.now() / HEURE) * HEURE + Number(curseur.value) * HEURE;

  function chargerCarte(cle) {
    if (!cartes.has(cle)) {
      const promesse = (async () => {
        const reponse = await requete(`${RELAIS}&t=${cle}`, {}, DELAI_REQUETE);
        if (!reponse.ok) {
          const corps = await reponse.json().catch(() => null);
          throw Object.assign(new Error(corps?.erreur ?? `HTTP ${reponse.status}`), { statut: reponse.status });
        }
        const grille = JSON.parse(reponse.headers.get('X-Montis-Grille') ?? 'null');
        const codes = new Uint8Array(await reponse.arrayBuffer());
        if (!grille || codes.length !== grille.ni * grille.nj) throw new Error('Carte de pression incomplète');
        return { grille, codes };
      })();
      promesse.catch(() => cartes.delete(cle));
      cartes.set(cle, promesse);
      while (cartes.size > HEURES_GARDEES) cartes.delete(cartes.keys().next().value);
    }
    return cartes.get(cle);
  }

  function poserCouches() {
    const avant = map.getLayer(REPERE_CALQUES) ? REPERE_CALQUES : undefined;
    if (!map.getSource(SOURCE)) {
      map.addSource(SOURCE, { type: 'raster', tiles: [`${PROTOCOLE}://${cleAffichee}/{z}/{x}/{y}`], tileSize: 256, maxzoom: ZOOM_MAX });
      map.addLayer({ id: SOURCE, type: 'raster', source: SOURCE, paint: { 'raster-opacity': OPACITE, 'raster-fade-duration': 0 } }, avant);
    }
    if (!map.getSource(ISOBARES)) {
      map.addSource(ISOBARES, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addSource(CENTRES, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: ISOBARES, type: 'line', source: ISOBARES,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': 'rgba(20, 28, 48, 0.75)',
          // Tous les 20 hPa (1 000, 1 020…), un trait un peu plus marqué pour se repérer
          'line-width': ['interpolate', ['linear'], ['zoom'], 2, ['case', ['==', ['%', ['get', 'hpa'], 20], 0], 1.4, 0.8], 7, ['case', ['==', ['%', ['get', 'hpa'], 20], 0], 2.2, 1.3]],
        },
      });
      map.addLayer({
        id: NOMS, type: 'symbol', source: ISOBARES,
        layout: {
          'symbol-placement': 'line', 'symbol-spacing': 320, 'text-field': ['to-string', ['get', 'hpa']],
          'text-font': POLICE, 'text-size': 11, 'text-keep-upright': true, 'text-max-angle': 35,
        },
        paint: { 'text-color': '#10182c', 'text-halo-color': 'rgba(255, 255, 255, 0.85)', 'text-halo-width': 1.4 },
      });
      map.addLayer({
        id: CENTRES, type: 'symbol', source: CENTRES,
        layout: {
          'text-field': ['format', ['get', 'lettre'], { 'font-scale': 1.7 }, '\n', {}, ['to-string', ['get', 'hpa']], { 'font-scale': 0.75 }],
          'text-font': POLICE_GRAS, 'text-size': 15, 'text-line-height': 1.05, 'text-allow-overlap': false,
        },
        paint: {
          'text-color': ['case', ['==', ['get', 'type'], 'D'], BLEU_D, ROUGE_A],
          'text-halo-color': 'rgba(255, 255, 255, 0.92)', 'text-halo-width': 2,
        },
      });
    }
  }

  function retirerCouches() {
    for (const id of [CENTRES, NOMS, ISOBARES, SOURCE]) if (map.getLayer(id)) map.removeLayer(id);
    for (const id of [CENTRES, ISOBARES, SOURCE]) if (map.getSource(id)) map.removeSource(id);
  }

  // Isobares et centres : calculés une fois par heure affichée (un quart de seconde sur ordinateur)
  const traces = new Map(); // cle → { lignes, centres }
  function tracer(cle, carte) {
    if (!traces.has(cle)) {
      const champ = champLisse(carte.grille, carte.codes);
      traces.set(cle, {
        lignes: {
          type: 'FeatureCollection',
          features: isobares(carte.grille, champ).map(({ hpa, coordonnees }) => ({ type: 'Feature', properties: { hpa }, geometry: { type: 'LineString', coordinates: coordonnees } })),
        },
        centres: {
          type: 'FeatureCollection',
          features: centresPression(carte.grille, champ).map(({ type, lng, lat, hpa }) => ({ type: 'Feature', properties: { type, lettre: t(`pression.lettre-${type}`), hpa }, geometry: { type: 'Point', coordinates: [lng, lat] } })),
        },
      });
      while (traces.size > HEURES_GARDEES) traces.delete(traces.keys().next().value);
    }
    return traces.get(cle);
  }

  async function afficher() {
    if (!actif) return;
    const ici = ++demande;
    const cle = cleHeure(instantAffiche());
    erreur = false;
    statut.classList.remove('erreur');
    poser(statut, 'pression.chargement');
    try {
      const carte = await chargerCarte(cle);
      if (ici !== demande || !actif) return;
      affichee = carte;
      cleAffichee = cle;
      poserCouches();
      map.getSource(SOURCE).setTiles([`${PROTOCOLE}://${cle}/{z}/{x}/{y}`]);
      // Laisse la carte se dessiner avant le calcul des isobares
      await new Promise((fin) => setTimeout(fin, 30));
      if (ici !== demande || !actif) return;
      const { lignes, centres } = tracer(cle, carte);
      map.getSource(ISOBARES)?.setData(lignes);
      map.getSource(CENTRES)?.setData(centres);
      statut.textContent = '';
      delete statut.dataset.i18n;
      majLecture();
    } catch (e) {
      if (ici !== demande || !actif) return;
      console.warn('Carte de pression :', e);
      erreur = true;
      statut.classList.add('erreur');
      if (estHorsLigne()) poser(statut, 'pression.hors-ligne');
      else if (e.statut === 404) poser(statut, 'pression.absente');
      else poser(statut, 'pression.erreur', { message: messageErreur(e) });
    } finally {
      if (pastille.visible) pastille.maj();
    }
  }

  function afficherEcheance() {
    heureTexte.textContent = libelleHeure(instantAffiche()).long;
    ecartTexte.textContent = Number(curseur.value) === 0 ? t('vent.prochaine-heure') : t('vent.dans-h', { n: Number(curseur.value) });
    if (pastille.visible) pastille.maj();
  }

  function majLecture() {
    if (!affichee) {
      lecture.textContent = '';
      return;
    }
    const { lng, lat } = map.getCenter();
    const hpa = pressionAu(affichee.grille, affichee.codes, lng, lat);
    if (hpa === null) {
      lecture.textContent = '';
      return;
    }
    const tendance = hpa <= NORMALE - 5 ? 'basse' : hpa >= NORMALE + 5 ? 'haute' : 'normale';
    lecture.textContent = t(`pression.centre-${tendance}`, { hpa: nombre(Math.round(hpa)) });
  }

  curseur.addEventListener('input', () => {
    arreterLecture();
    afficherEcheance();
    clearTimeout(minuteur);
    minuteur = setTimeout(() => void afficher(), DELAI_CURSEUR);
  });
  map.on('moveend', () => {
    if (actif) majLecture();
  });
  map.on('style.load', () => {
    if (!actif || !cleAffichee) return;
    poserCouches();
    const trace = traces.get(cleAffichee);
    if (trace) {
      map.getSource(ISOBARES)?.setData(trace.lignes);
      map.getSource(CENTRES)?.setData(trace.centres);
    }
  });
  surPreferences(() => {
    afficherEcheance();
    majLecture();
    // Lettres D et A (L et H en anglais) refaites dans la langue choisie
    traces.clear();
    if (actif && affichee) void afficher();
  });
  auRetourDuReseau(() => {
    if (actif && erreur) void afficher();
  });

  return {
    id: 'pression',
    reseauRequis: true,
    labelCle: 'pression.titre',
    icone: 'pression',
    panneau,
    // `onFermer` : la ✕ de la pastille arrête la carte comme sa ligne du menu
    activer({ onFermer } = {}) {
      actif = true;
      fermeture = onFermer ?? null;
      pastille.montrer(true);
      // Toute la Terre éclairée, sans nuit ni lumières des villes : on voit les pays sous les couleurs
      fixerPleinJour(true);
      document.body.classList.add('pression-active');
      marquerFrontieres(true);
      if (map.getZoom() > ZOOM_CONTINENT + 1) {
        map.flyTo({ center: map.getCenter(), zoom: ZOOM_CONTINENT, pitch: 0, bearing: 0, duration: 1600, essential: true });
      }
      afficherEcheance();
      void afficher();
    },
    desactiver() {
      actif = false;
      demande += 1;
      arreterLecture();
      // L'éclairage choisi dans la vue d'espace revient (un jeu en cours garde le sien)
      if (!document.body.classList.contains('jeu-en-cours')) fixerPleinJour(lire('globe-plein-jour', false));
      document.body.classList.remove('pression-active');
      marquerFrontieres(false);
      clearTimeout(minuteur);
      pastille.montrer(false);
      affichee = null;
      cleAffichee = null;
      retirerCouches();
    },
  };
}
