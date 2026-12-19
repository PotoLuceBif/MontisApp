import { lire, ecrire } from './reglages.js';
import { Marker } from 'maplibre-gl';
import { auRetourDuReseau, dateHorsLigne, estHorsLigne, texteDonneesDu } from './hors-ligne.js';
import { DECALAGE_PIN, creerPinSeul } from './pins.js';
import { formatAltitude, formatCumulNeige, formatNeige, formatPluie, formatTemp, formatVent } from './unites.js';
import { langue, surPreferences } from './preferences.js';
import { formatDate, heureCourte, nomJour, surLangue, t, ta, ti, tt, poser } from './i18n.js';
import { pointCardinal } from './vent-calcul.js';
import { creerSectionSoleil } from './meteo-soleil.js';
import { creerFlocon, creerIconeMeteo, descriptionMeteo } from './meteo-icone.js';
import { decalageAppareil } from './soleil.js';
import { MINI_PLUIE, creerPastilleCouche } from './couches-actives.js';
import { creerFrise } from './meteo-frise.js';
import { couleurTemperature, cumulNeige, indicesHeures } from './frise-calcul.js';
import { erreurHttp, messageErreur, requete as requeteReseau } from './requete.js';
import { choisirEndroit } from './choix-endroit.js';
import { hauteurBarre, quartsAVenir, resumePluie } from './pluie-heure-calcul.js';

const API_RADAR = 'https://api.rainviewer.com/public/weather-maps.json';
const PAGE_METEOSUISSE =
  'https://www.meteosuisse.admin.ch/services-et-publications/applications/precipitations.html';
const COUCHE_RADAR = 'meteo-radar';
const INTERVALLE_ANIMATION = 650;
const OPACITE_RADAR = 0.68;
const FONDU_RADAR = 300; // ms : une image se fond dans la suivante
const API_PLUIE_HEURE = 'https://api.open-meteo.com/v1/forecast';
const GARDE_PLUIE_HEURE = 5 * 60000;
// Palette « Universal Blue » de RainViewer (tableau des couleurs de son API) : une case par intensité
const LEGENDE_RADAR = [
  ['radar.faible', ['#88ddee', '#00a3e0', '#005588']],
  ['radar.moderee', ['#ffee00', '#ffaa00']],
  ['radar.forte', ['#ff4400', '#c10000']],
  ['radar.orage', ['#ffaaff', '#ff77ff']],
  ['radar.neige', ['#bfffff', '#7fbfff', '#2f6fff']],
];
const MAX_ZOOM_RADAR = 7;
const SOURCES = ['rainviewer', 'meteosuisse'];
const API_PREVISIONS = 'https://api.open-meteo.com/v1/forecast';
const API_GEOCODAGE = 'https://photon.komoot.io/reverse';
const API_RECHERCHE_GEOCODAGE = 'https://photon.komoot.io/api/';
const METEO_LOCATION = 'meteo-position';
const DELAI_PREVISIONS = 15000;
const TYPES_LIEU = ['city', 'town', 'village', 'hamlet', 'locality', 'municipality'];
const ECART_CENTRE_KM = 0.5; // au-delà, les prévisions ne correspondent plus au centre de la carte

const formaterHeure = (timestamp) => heureCourte(timestamp * 1000);

function lireImagesRadar(donnees) {
  if (
    !donnees ||
    typeof donnees !== 'object' ||
    typeof donnees.host !== 'string' ||
    !Array.isArray(donnees.radar?.past)
  ) {
    throw new Error(t('radar.inattendu'));
  }

  const host = new URL(donnees.host);
  if (
    host.protocol !== 'https:' ||
    (host.hostname !== 'rainviewer.com' && !host.hostname.endsWith('.rainviewer.com'))
  ) {
    throw new Error(t('radar.domaine'));
  }

  const images = donnees.radar.past
    .filter((image) =>
      Number.isInteger(image?.time) &&
      typeof image.path === 'string' &&
      /^\/v2\/radar\/[a-zA-Z0-9_-]+$/.test(image.path)
    )
    .sort((a, b) => a.time - b.time);

  if (images.length === 0) {
    throw new Error(t('radar.aucune'));
  }

  return { host: host.origin, images };
}

export function creerRadarPluie(map) {
  const panneau = document.createElement('div');
  panneau.className = 'radar-panneau';
  panneau.innerHTML = `
    <section class="pluie-heure" ${ta('aria-label', 'pluie-heure.titre')}>
      <div class="pluie-heure-tete"><strong ${ti('pluie-heure.titre')}>${t('pluie-heure.titre')}</strong><span ${ti('pluie-heure.lieu')}>${t('pluie-heure.lieu')}</span></div>
      <p class="pluie-heure-phrase" aria-live="polite"></p>
      <div class="pluie-heure-barres" aria-hidden="true"></div>
      <div class="pluie-heure-heures" aria-hidden="true"></div>
    </section>
    <div class="radar-sources" role="tablist" ${ta('aria-label', 'radar.source')}>
      <button type="button" id="radar-source-rainviewer" role="tab" aria-controls="radar-vue-rainviewer" ${ti('radar.monde')}>${t('radar.monde')}</button>
      <button type="button" id="radar-source-meteosuisse" role="tab" aria-controls="radar-vue-meteosuisse" ${ti('radar.alpes')}>${t('radar.alpes')}</button>
    </div>
    <section id="radar-vue-rainviewer" class="radar-source-vue" role="tabpanel" aria-labelledby="radar-source-rainviewer" hidden>
      <p class="radar-statut" role="status" aria-live="polite">${t('radar.activer')}</p>
      <div class="radar-controles" hidden>
        <div class="radar-actions garde-reduit">
          <button type="button" class="radar-lecture">${t('radar.lire')}</button>
          <button type="button" class="radar-actuel" ${ti('radar.actualiser')}>${t('radar.actualiser')}</button>
        </div>
        <label class="radar-temps garde-reduit">
          <span class="radar-heure"></span>
          <input class="radar-curseur" type="range" min="0" max="0" value="0" step="1" ${ta('aria-label', 'radar.image')}>
        </label>
        <div class="radar-legende" aria-hidden="true">${LEGENDE_RADAR.map(([cle, couleurs]) => `<span><i style="background: linear-gradient(to right, ${couleurs.join(', ')})"></i>${tt(cle)}</span>`).join('')}</div>
        <p class="radar-aide" ${ti('radar.aide')}>${t('radar.aide')}</p>
        <p class="radar-credit" data-i18n-html="radar.credit">${t('radar.credit')}</p>
      </div>
    </section>
    <section id="radar-vue-meteosuisse" class="radar-source-vue" role="tabpanel" aria-labelledby="radar-source-meteosuisse" hidden>
      <p class="radar-description" ${ti('radar.ms-description')}>${t('radar.ms-description')}</p>
      <a class="radar-lien-externe" href="${PAGE_METEOSUISSE}" target="_blank" rel="noopener noreferrer">
        ${tt('radar.ms-ouvrir')} <span aria-hidden="true">↗</span>
      </a>
      <p class="radar-aide" ${ti('radar.ms-aide')}>${t('radar.ms-aide')}</p>
    </section>
  `;

  const boutonsSources = {
    rainviewer: panneau.querySelector('#radar-source-rainviewer'),
    meteosuisse: panneau.querySelector('#radar-source-meteosuisse'),
  };
  const vuesSources = {
    rainviewer: panneau.querySelector('#radar-vue-rainviewer'),
    meteosuisse: panneau.querySelector('#radar-vue-meteosuisse'),
  };
  const statut = panneau.querySelector('.radar-statut');
  const controles = panneau.querySelector('.radar-controles');
  const curseur = panneau.querySelector('.radar-curseur');
  const heure = panneau.querySelector('.radar-heure');
  const lecture = panneau.querySelector('.radar-lecture');
  const actuel = panneau.querySelector('.radar-actuel');
  const pluiePhrase = panneau.querySelector('.pluie-heure-phrase');
  const pluieBarres = panneau.querySelector('.pluie-heure-barres');
  const pluieHeures = panneau.querySelector('.pluie-heure-heures');

  let actif = false;
  let sourceCourante = lire('meteo-source', 'rainviewer');
  if (!SOURCES.includes(sourceCourante)) sourceCourante = 'rainviewer';
  let images = [];
  let host = '';
  let indexCourant = -1;
  let controleur = null;
  let minuteurLecture = null;
  let fermeture = null;
  let dejaLu = false;

  // Pastille sur la carte : le radar reste affiché panneau Météo fermé
  const pastille = creerPastilleCouche({
    ordre: 3,
    nom: () => {
      if (statut.classList.contains('erreur')) return t('radar.court-erreur');
      const image = images[indexCourant];
      return image ? t('radar.court-heure', { heure: formaterHeure(image.time) }) : t('radar.court');
    },
    legende: () => MINI_PLUIE,
    onOuvrir: () => window.dispatchEvent(new CustomEvent('montis:ouvrir-module', { detail: { categorie: 'meteo', module: 'radar', section: 'pluie' } })),
    onRetirer: () => fermeture?.(),
  });
  // Rien sur la carte avec MétéoSuisse (lien vers son site) : pas de pastille
  const majPastille = () => {
    pastille.montrer(actif && sourceCourante === 'rainviewer');
    if (pastille.visible) pastille.maj();
  };

  function arreterLecture() {
    if (minuteurLecture !== null) clearInterval(minuteurLecture);
    minuteurLecture = null;
    poser(lecture, 'radar.lire');
  }

  function urlTuiles(image) {
    return `${host}${image.path}/512/{z}/{x}/{y}/2/1_1.png`;
  }

  // Une couche par image, toutes chargées d'avance, une seule visible : l'animation passe de l'une à l'autre en
  // fondu, sans attendre ni faire clignoter les tuiles (avant, chaque image remplaçait les tuiles de la précédente)
  const idImage = (k) => `${COUCHE_RADAR}-${k}`;
  let couchesPosees = 0;
  function retirerCouchesRadar() {
    for (let k = 0; k < couchesPosees; k += 1) {
      if (map.getLayer(idImage(k))) map.removeLayer(idImage(k));
      if (map.getSource(idImage(k))) map.removeSource(idImage(k));
    }
    couchesPosees = 0;
  }
  function poserCouchesRadar() {
    retirerCouchesRadar();
    const premiereEtiquette = map.getStyle().layers.find((layer) => layer.type === 'symbol');
    images.forEach((image, k) => {
      map.addSource(idImage(k), { type: 'raster', tiles: [urlTuiles(image)], tileSize: 512, maxzoom: MAX_ZOOM_RADAR, attribution: t('radar.attribution') });
      map.addLayer({
        id: idImage(k), type: 'raster', source: idImage(k),
        layout: { visibility: 'none' },
        paint: { 'raster-opacity': 0, 'raster-opacity-transition': { duration: FONDU_RADAR, delay: 0 }, 'raster-fade-duration': 0 },
      }, premiereEtiquette?.id);
    });
    couchesPosees = images.length;
  }
  function majCouchesRadar() {
    const montrer = actif && sourceCourante === 'rainviewer';
    for (let k = 0; k < couchesPosees; k += 1) {
      if (!map.getLayer(idImage(k))) continue;
      map.setLayoutProperty(idImage(k), 'visibility', montrer ? 'visible' : 'none');
      map.setPaintProperty(idImage(k), 'raster-opacity', k === indexCourant ? OPACITE_RADAR : 0);
    }
  }

  function afficherImage(index) {
    if (images.length === 0) return;
    indexCourant = Math.max(0, Math.min(index, images.length - 1));
    const image = images[indexCourant];
    curseur.value = String(indexCourant);
    // L'heure de l'image et son âge : « 14h20 · il y a 20 min », « 14h40 · dernière image »
    const minutes = Math.max(0, Math.round((Date.now() / 1000 - image.time) / 60));
    if (indexCourant === images.length - 1) poser(heure, 'radar.image-derniere', { heure: formaterHeure(image.time), n: minutes });
    else poser(heure, 'radar.image-il-y-a', { heure: formaterHeure(image.time), n: minutes });

    if (couchesPosees !== images.length) poserCouchesRadar();
    majCouchesRadar();
    majPastille();
  }

  async function chargerImages() {
    controleur?.abort();
    controleur = new AbortController();
    statut.classList.remove('erreur');
    poser(statut, 'radar.chargement');
    majPastille();
    actuel.disabled = true;

    try {
      const reponse = await requeteReseau(API_RADAR, { signal: controleur.signal });
      if (!reponse.ok) throw erreurHttp(reponse);

      const resultat = lireImagesRadar(await reponse.json());
      if (!actif) return;

      host = resultat.host;
      images = resultat.images;
      curseur.max = String(images.length - 1);
      controles.hidden = false;
      arreterLecture();
      poserCouchesRadar();
      afficherImage(images.length - 1);
      poser(statut, 'radar.charge', { n: images.length });
      // À l'ouverture, les deux dernières heures défilent une fois, puis la carte reste sur la dernière image
      if (!dejaLu) {
        dejaLu = true;
        setTimeout(() => { if (actif && minuteurLecture === null) lecture.click(); }, 1500);
      }
    } catch (erreur) {
      if (erreur.name === 'AbortError') return;
      statut.classList.add('erreur');
      poser(statut, 'radar.indisponible', { message: messageErreur(erreur) });
      actuel.disabled = false;
      majPastille();
      console.warn('Chargement du radar météo impossible :', erreur);
    } finally {
      if (controleur?.signal.aborted === false) actuel.disabled = false;
    }
  }

  auRetourDuReseau(() => {
    if (actif && sourceCourante === 'rainviewer' && statut.classList.contains('erreur')) void chargerImages();
  });

  function choisirSource(source) {
    sourceCourante = source;
    ecrire('meteo-source', source);
    for (const id of SOURCES) {
      const selectionnee = id === source;
      boutonsSources[id].classList.toggle('actif', selectionnee);
      boutonsSources[id].setAttribute('aria-selected', String(selectionnee));
      boutonsSources[id].tabIndex = selectionnee ? 0 : -1;
      vuesSources[id].hidden = !selectionnee;
    }

    if (source === 'meteosuisse') {
      controleur?.abort();
      arreterLecture();
      majCouchesRadar();
    } else if (actif) {
      if (images.length > 0) afficherImage(indexCourant < 0 ? images.length - 1 : indexCourant);
      void chargerImages();
    }
    majPastille();
  }

  for (const [index, source] of SOURCES.entries()) {
    boutonsSources[source].addEventListener('click', () => choisirSource(source));
    boutonsSources[source].addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') {
        return;
      }
      event.preventDefault();
      const nextIndex = event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? SOURCES.length - 1
          : (index + (event.key === 'ArrowRight' ? 1 : -1) + SOURCES.length) % SOURCES.length;
      const nextSource = SOURCES[nextIndex];
      choisirSource(nextSource);
      boutonsSources[nextSource].focus();
    });
  }

  curseur.addEventListener('input', () => afficherImage(Number(curseur.value)));
  lecture.addEventListener('click', () => {
    if (minuteurLecture !== null) {
      arreterLecture();
      return;
    }

    if (indexCourant >= images.length - 1) afficherImage(0);
    poser(lecture, 'radar.pause');
    minuteurLecture = setInterval(() => {
      if (indexCourant >= images.length - 1) {
        arreterLecture();
        return;
      }
      afficherImage(indexCourant + 1);
    }, INTERVALLE_ANIMATION);
  });
  actuel.addEventListener('click', chargerImages);
  choisirSource(sourceCourante);
  surLangue(() => {
    poser(lecture, minuteurLecture !== null ? 'radar.pause' : 'radar.lire');
    if (indexCourant >= 0 && images[indexCourant]) afficherImage(indexCourant);
    if (images.length && !statut.classList.contains('erreur')) poser(statut, 'radar.charge', { n: images.length });
    else if (!images.length && !statut.classList.contains('erreur')) poser(statut, 'radar.activer');
    if (dernierePluie) dessinerPluieHeure(dernierePluie);
  });

  // ---------- Pluie dans les deux heures, au centre de la carte ----------
  // Open-Meteo, quart d'heure par quart d'heure ; position arrondie au centième (1 km) et réponse gardée 5 min
  const pluiesGardees = new Map();
  let dernierePluie = null;
  let pluieDemandee = 0;
  let minuteurPluie = null;
  async function chargerPluieHeure() {
    const ici = ++pluieDemandee;
    const { lng, lat } = map.getCenter();
    const cle = `${lat.toFixed(2)},${lng.toFixed(2)}`;
    try {
      let gardee = pluiesGardees.get(cle);
      if (!gardee || Date.now() - gardee.recu > GARDE_PLUIE_HEURE) {
        const params = new URLSearchParams({
          latitude: lat.toFixed(2), longitude: lng.toFixed(2), minutely_15: 'precipitation,snowfall',
          forecast_minutely_15: '10', past_minutely_15: '1', timezone: 'GMT',
        });
        const reponse = await requeteReseau(`${API_PLUIE_HEURE}?${params}`);
        if (!reponse.ok) throw erreurHttp(reponse);
        gardee = { recu: Date.now(), donnees: await reponse.json() };
        pluiesGardees.set(cle, gardee);
        if (pluiesGardees.size > 20) pluiesGardees.delete(pluiesGardees.keys().next().value);
      }
      if (ici !== pluieDemandee || !actif) return;
      dernierePluie = quartsAVenir(gardee.donnees);
      dessinerPluieHeure(dernierePluie);
    } catch (erreur) {
      if (ici !== pluieDemandee) return;
      dernierePluie = null;
      pluieBarres.replaceChildren();
      pluieHeures.replaceChildren();
      poser(pluiePhrase, 'pluie-heure.indisponible', { message: messageErreur(erreur) });
    }
  }

  function dessinerPluieHeure(quarts) {
    const resume = resumePluie(quarts);
    if (!resume) {
      pluieBarres.replaceChildren();
      pluieHeures.replaceChildren();
      poser(pluiePhrase, 'pluie-heure.vide');
      return;
    }
    const variables = { ...resume.variables };
    if (variables.heure) variables.heure = heureCourte(variables.heure);
    if (variables.intensite) variables.intensite = t(`pluie-heure.${variables.sorte}-${variables.intensite}`);
    if (variables.sorte) variables.sorte = t(`pluie-heure.${variables.sorte}`);
    // Majuscule en tête : la phrase peut commencer par l'intensité (« Pluie faible jusqu'à 15h30. ») ; refaite au
    // changement de langue par surLangue
    const texte = t(resume.cle, variables);
    delete pluiePhrase.dataset.i18n;
    delete pluiePhrase.dataset.i18nVars;
    pluiePhrase.textContent = texte.charAt(0).toUpperCase() + texte.slice(1);
    pluieBarres.replaceChildren(...quarts.map((q) => {
      const barre = document.createElement('span');
      barre.className = `pluie-heure-barre ${q.intensite}${q.neige ? ' neige' : ''}`;
      barre.style.setProperty('--h', String(hauteurBarre(q.mm)));
      barre.title = `${heureCourte(q.debut)} · ${formatPluie(q.mm)}`;
      return barre;
    }));
    // Repères : maintenant, dans une heure, dans deux heures
    const fin = quarts[quarts.length - 1].debut + 15 * 60000;
    pluieHeures.replaceChildren(...[quarts[0].debut, quarts[Math.min(4, quarts.length - 1)].debut, fin].map((instant, k) => {
      const repere = document.createElement('span');
      repere.textContent = k === 0 ? t('pluie-heure.maintenant') : heureCourte(instant);
      return repere;
    }));
  }

  const surDeplacementPluie = () => {
    clearTimeout(minuteurPluie);
    minuteurPluie = setTimeout(() => { if (actif) void chargerPluieHeure(); }, 700);
  };

  return {
    id: 'radar',
    reseauRequis: true,
    labelCle: 'radar.titre',
    icone: 'radar',
    panneau,
    // `onFermer` : la ✕ de la pastille arrête le radar comme sa ligne du menu
    activer({ onFermer } = {}) {
      actif = true;
      fermeture = onFermer ?? null;
      majPastille();
      poser(pluiePhrase, 'pluie-heure.chargement');
      void chargerPluieHeure();
      map.on('moveend', surDeplacementPluie);
      if (sourceCourante === 'rainviewer') {
        majCouchesRadar();
        void chargerImages();
      }
    },
    desactiver() {
      actif = false;
      controleur?.abort();
      arreterLecture();
      majPastille();
      majCouchesRadar();
      map.off('moveend', surDeplacementPluie);
      clearTimeout(minuteurPluie);
      pluieDemandee += 1;
    },
  };
}

function formaterDirection(degres) {
  if (!Number.isFinite(degres)) return '—';
  return pointCardinal(degres);
}

function lirePositionMeteo() {
  const position = lire(METEO_LOCATION, null);
  if (
    position &&
    Number.isFinite(position.longitude) &&
    Number.isFinite(position.latitude) &&
    Math.abs(position.longitude) <= 180 &&
    Math.abs(position.latitude) <= 90
  ) {
    return position;
  }
  return null;
}

function distanceEntrePositions(a, b) {
  const radians = Math.PI / 180;
  const deltaLatitude = (b.latitude - a.latitude) * radians;
  const deltaLongitude = (b.longitude - a.longitude) * radians;
  const sinusLatitude = Math.sin(deltaLatitude / 2);
  const sinusLongitude = Math.sin(deltaLongitude / 2);
  const valeur =
    sinusLatitude ** 2 +
    Math.cos(a.latitude * radians) * Math.cos(b.latitude * radians) * sinusLongitude ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, valeur)));
}

function nomVilleDepuisGeocodage(features) {
  for (const feature of features) {
    const proprietes = feature?.properties;
    for (const type of TYPES_LIEU) {
      const nom = proprietes?.[type];
      if (typeof nom === 'string' && nom.trim()) return nom.trim();
    }

    const nom = proprietes?.name;
    if (
      proprietes?.osm_key === 'place' &&
      TYPES_LIEU.includes(proprietes.osm_value) &&
      typeof nom === 'string' &&
      nom.trim()
    ) {
      return nom.trim();
    }
  }
  return '';
}

function codePostalDepuisGeocodage(features, nomVille, codePays) {
  const normaliser = (valeur) => valeur.trim().toLocaleLowerCase('fr');
  const villeNormalisee = normaliser(nomVille);
  const paysNormalise = typeof codePays === 'string' ? codePays.toLowerCase() : '';
  const code = features.find((feature) => {
    const proprietes = feature?.properties;
    const postal = proprietes?.postcode;
    const paysFeature =
      typeof proprietes?.countrycode === 'string'
        ? proprietes.countrycode.toLowerCase()
        : '';
    const memePays =
      !paysNormalise || !paysFeature || paysFeature === paysNormalise;
    const memeVille = [
      proprietes?.name,
      proprietes?.city,
      proprietes?.town,
      proprietes?.village,
      proprietes?.hamlet,
    ].some((nom) => typeof nom === 'string' && normaliser(nom) === villeNormalisee);
    return (
      memePays &&
      memeVille &&
      (typeof postal === 'string' || typeof postal === 'number') &&
      String(postal).trim()
    );
  })?.properties?.postcode;
  return code ? String(code).trim() : '';
}

export function creerConditionsLocales(map) {
  const panneau = document.createElement('div');
  panneau.className = 'meteo-locale';
  panneau.innerHTML = `
    <section class="meteo-emplacement" ${ta('aria-label', 'meteo.lieu')}>
      <p class="meteo-emplacement-titre" ${ti('meteo.lieu')}>${t('meteo.lieu')}</p>
      <div class="meteo-recherche">
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="10.8" cy="10.8" r="6.3"/><path d="m16 16 4.5 4.5"/></svg>
        <input type="text" class="meteo-recherche-champ" autocomplete="off" enterkeyhint="search" spellcheck="false"
          role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="meteo-recherche-liste"
          ${ta('placeholder', 'meteo.recherche')} ${ta('aria-label', 'meteo.recherche-aria')}>
      </div>
      <div class="meteo-recherche-liste rando-liste" id="meteo-recherche-liste" role="listbox" hidden></div>
      <div class="meteo-mode-lieu" role="group" ${ta('aria-label', 'meteo.lieu')}>
        <button type="button" class="meteo-mode-centre" aria-pressed="true">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="1.6"/>
            <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/>
          </svg>
          <span ${ti('meteo.centre')}>${t('meteo.centre')}</span>
        </button>
        <button type="button" class="meteo-choisir" aria-pressed="false">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z"/><circle cx="12" cy="10" r="2.3"/>
          </svg>
          <span>${t('meteo.point-carte')}</span>
        </button>
      </div>
      <p class="meteo-coordonnees">
        <span class="meteo-coordonnees-valeurs">${t('meteo.attente-coord')}</span>
        <span class="meteo-lieu-proche" hidden></span>
        <span class="meteo-code-postal" hidden></span>
      </p>
      <p class="meteo-emplacement-aide" ${ti('meteo.aide-lieu')}>${t('meteo.aide-lieu')}</p>
      <button type="button" class="meteo-reessayer meteo-recentrer" hidden ${ti('meteo.actualiser-centre')}>${t('meteo.actualiser-centre')}</button>
    </section>
    <p class="meteo-locale-statut" role="status" aria-live="polite">${t('meteo.calculees-centre')}</p>
    <button type="button" class="meteo-reessayer" hidden ${ti('meteo.reessayer')}>${t('meteo.reessayer')}</button>
    <section class="meteo-actuelle" hidden ${ta('aria-label', 'meteo.actuelles')}></section>
    <section class="meteo-horaire" hidden ${ta('aria-label', 'meteo.horaire')}>
      <h3>${t('meteo.24h')}</h3>
      <div class="meteo-heures"></div>
    </section>
    <section class="meteo-jours" hidden ${ta('aria-label', 'meteo.5-jours-aria')}>
      <h3 ${ti('meteo.5-jours')}>${t('meteo.5-jours')}</h3>
      <div class="meteo-jours-liste" role="group" ${ta('aria-label', 'meteo.choisir-jour')}></div>
    </section>
    <p class="meteo-credit" data-i18n-html="meteo.credit">${t('meteo.credit')}</p>
  `;

  const boutonChoisir = panneau.querySelector('.meteo-choisir');
  const boutonModeCentre = panneau.querySelector('.meteo-mode-centre');
  const valeursCoordonnees = panneau.querySelector('.meteo-coordonnees-valeurs');
  const lieuProche = panneau.querySelector('.meteo-lieu-proche');
  const codePostal = panneau.querySelector('.meteo-code-postal');
  const statut = panneau.querySelector('.meteo-locale-statut');
  const boutonReessayer = panneau.querySelector('.meteo-reessayer:not(.meteo-recentrer)');
  const boutonCentre = panneau.querySelector('.meteo-recentrer');
  const actuelle = panneau.querySelector('.meteo-actuelle');
  const sectionJours = panneau.querySelector('.meteo-jours');
  const jours = panneau.querySelector('.meteo-jours-liste');
  const horaire = panneau.querySelector('.meteo-horaire');
  const titreHoraire = horaire.querySelector('h3');
  const heures = panneau.querySelector('.meteo-heures');
  const texteBoutonChoisir = boutonChoisir.querySelector('span');
  const champRecherche = panneau.querySelector('.meteo-recherche-champ');
  const listeRecherche = panneau.querySelector('.meteo-recherche-liste');
  const soleil = creerSectionSoleil();
  panneau.querySelector('.meteo-jours').after(soleil.section);
  // La frise montre l'évolution ; les cartes en dessous gardent le détail de chaque heure
  const frise = creerFrise({ onHeure: (index) => marquerCarte(index, true) });
  heures.before(frise.element);

  let actif = false;
  let selectionEnCours = false;
  let controleur = null;
  let marqueur = null;
  let pin = null;
  let position = lirePositionMeteo();
  let positionChoisie = Boolean(position);
  let previsionsHoraires = null;
  let previsionsJournalieres = null;
  let dateSelectionnee = null;
  let heureActuelle = null;
  let nomVilleProche = '';
  let decalageLieu = null; // fuseau du lieu donné par Open-Meteo, en minutes
  let minuteurSoleil = null;
  let altitudeLieu = null;

  // Le soleil se calcule sans réseau : affiché dès le choix du lieu, même si les prévisions échouent
  function majSoleil() {
    soleil.afficher({
      position,
      jour: dateSelectionnee,
      decalage: decalageLieu ?? decalageAppareil(),
      fuseauDuLieu: decalageLieu !== null,
    });
  }

  function centreCarte() {
    const centre = map.getCenter();
    return { longitude: centre.lng, latitude: centre.lat };
  }

  // Les deux boutons disent d'où viennent les prévisions : centre de la carte ou point posé
  function majModeLieu() {
    const surPoint = positionChoisie || selectionEnCours;
    boutonModeCentre.setAttribute('aria-pressed', String(!surPoint));
    boutonChoisir.setAttribute('aria-pressed', String(surPoint));
    boutonChoisir.classList.toggle('en-cours', selectionEnCours);
    poser(texteBoutonChoisir, selectionEnCours ? 'meteo.annuler' : positionChoisie ? 'meteo.deplacer-court' : 'meteo.point-carte');
  }

  // Le libellé et le bouton disent si les prévisions correspondent encore au centre de la carte
  function majLieu() {
    if (!actif || !position) return;
    const eloigne = distanceEntrePositions(position, centreCarte()) > ECART_CENTRE_KM;
    boutonCentre.hidden = positionChoisie || !eloigne;
    majModeLieu();
  }

  function afficherCoordonnees(position) {
    valeursCoordonnees.textContent =
      `${position.latitude.toFixed(3)}°, ${position.longitude.toFixed(3)}°`;

    const source = map.getSource('osm-vecteur');
    const classesLieu = new Set(['city', 'town', 'village', 'hamlet']);
    const candidats = source
      ? map.querySourceFeatures('osm-vecteur', { sourceLayer: 'place' })
      : [];
    let nomProche = '';
    let distanceProche = Infinity;

    for (const candidat of candidats) {
      const proprietes = candidat.properties;
      const coordonneesLieu = candidat.geometry?.type === 'Point'
        ? candidat.geometry.coordinates
        : null;
      const nom = proprietes?.['name:fr'] || proprietes?.name;
      if (
        !classesLieu.has(proprietes?.class) ||
        typeof nom !== 'string' ||
        !nom.trim() ||
        !coordonneesLieu ||
        !Number.isFinite(coordonneesLieu[0]) ||
        !Number.isFinite(coordonneesLieu[1])
      ) {
        continue;
      }

      const distance = distanceEntrePositions(position, {
        longitude: coordonneesLieu[0],
        latitude: coordonneesLieu[1],
      });
      if (distance < distanceProche) {
        distanceProche = distance;
        nomProche = nom.trim();
      }
    }

    nomVilleProche = nomProche;
    lieuProche.textContent = nomProche ? `· ${nomProche}` : '';
    lieuProche.hidden = !nomProche;
  }

  async function chargerCodePostal(position, requete) {
    poser(codePostal, 'meteo.cp-recherche');
    codePostal.hidden = false;
    const params = new URLSearchParams({
      lat: String(position.latitude),
      lon: String(position.longitude),
    });

    try {
      const reponse = await requeteReseau(`${API_GEOCODAGE}?${params}`, { signal: requete.signal });
      if (!reponse.ok) {
        throw new Error(t('meteo.geocodage-http', { statut: reponse.status }));
      }

      const donnees = await reponse.json();
      if (requete.signal.aborted || controleur !== requete || !actif) return;
      const features = Array.isArray(donnees?.features) ? donnees.features : [];
      const nomGeocode = nomVilleDepuisGeocodage(features);
      if (nomGeocode) {
        nomVilleProche = nomGeocode;
        lieuProche.textContent = `· ${nomGeocode}`;
        lieuProche.hidden = false;
      }

      let code = features
        .map((feature) => feature?.properties?.postcode)
        .find(
          (valeur) =>
            (typeof valeur === 'string' || typeof valeur === 'number') &&
            String(valeur).trim()
        );
      if (!code && nomVilleProche) {
        const pays = features.find((feature) => feature?.properties?.countrycode)
          ?.properties?.countrycode;
        const paramsRecherche = new URLSearchParams({
          q: pays ? `${nomVilleProche}, ${pays}` : nomVilleProche,
          limit: '5',
        });
        const reponseRecherche = await requeteReseau(
          `${API_RECHERCHE_GEOCODAGE}?${paramsRecherche}`,
          { signal: requete.signal }
        );
        if (!reponseRecherche.ok) {
          throw new Error(t('meteo.geocodage-http', { statut: reponseRecherche.status }));
        }
        const resultats = await reponseRecherche.json();
        if (requete.signal.aborted || controleur !== requete || !actif) return;
        const resultatsVille = Array.isArray(resultats?.features) ? resultats.features : [];
        code = codePostalDepuisGeocodage(resultatsVille, nomVilleProche, pays);
      }
      if (!code) {
        poser(codePostal, 'meteo.cp-indisponible');
        return;
      }

      codePostal.textContent = `· ${String(code).trim()}`;
    } catch (erreur) {
      if (requete.signal.aborted || controleur !== requete || !actif) return;
      poser(codePostal, 'meteo.cp-indisponible');
      console.warn('Recherche du code postal impossible :', erreur);
    }
  }

  // Normal quand la météo suit le centre de la carte, sélectionné quand le point est posé ou en cours de choix
  // Le pin n'a pas de pastille : sans le panneau Météo à l'écran, il ne dirait plus rien (demande du propriétaire du 13 novembre 2026).
  // Réduit, le panneau reste là, le pin aussi.
  let observateurPanneau = null;
  function majVisibilitePin() {
    const flottant = panneau.closest('.outil-rapide-panneau');
    if (flottant && !observateurPanneau) {
      observateurPanneau = new MutationObserver(majVisibilitePin);
      observateurPanneau.observe(flottant, { attributes: true, attributeFilter: ['hidden'] });
    }
    if (marqueur) marqueur.getElement().style.visibility = flottant?.hidden ? 'hidden' : '';
  }

  function majPin() {
    majVisibilitePin();
    pin?.changerEtat(positionChoisie || selectionEnCours ? 'selected' : '');
  }

  function annulerSelection() {
    if (!selectionEnCours) return;
    selectionEnCours = false;
    majPin();
    majModeLieu();
  }

  // Point des prévisions choisi comme dans Horizon (demande du propriétaire du 4 décembre 2026) : repère fixe au
  // centre, on déplace la carte dessous, « Prévisions ici » ; le panneau Météo s'efface le temps du choix et revient
  const rouvrirMeteo = () => window.dispatchEvent(new CustomEvent('montis:ouvrir-module', { detail: { categorie: 'meteo', module: 'meteo-locale' } }));
  function choisirSurCarte() {
    if (!actif || selectionEnCours) return;
    selectionEnCours = true;
    majPin();
    majModeLieu();
    // On part du point actuel des prévisions
    if (position) map.easeTo({ center: [position.longitude, position.latitude], duration: 400 });
    choisirEndroit(map, {
      libelle: 'meteo.previsions-ici',
      titre: 'meteo.placer-titre',
      valider: ({ lng, lat }) => {
        annulerSelection();
        position = { longitude: lng, latitude: lat };
        positionChoisie = true;
        ecrire(METEO_LOCATION, position);
        rouvrirMeteo();
        if (actif) chargerPrevisions();
      },
      annuler: () => {
        annulerSelection();
        rouvrirMeteo();
      },
    });
  }

  function afficherHeures(donnees, debut, date = null) {
    const indices = indicesHeures(donnees.time, debut, date);
    if (date) poser(titreHoraire, 'meteo.previsions-jour', { jour: formaterJour(date) });
    else poser(titreHoraire, 'meteo.24h');

    heures.replaceChildren();

    for (const index of indices) {
      const carte = document.createElement('article');
      carte.className = 'meteo-heure';
      carte.dataset.index = String(index);
      const heureLocale = document.createElement('time');
      heureLocale.textContent = donnees.time[index].slice(11, 16);
      const symbole = creerIconeMeteo(donnees.weather_code[index]);
      const temperature = document.createElement('strong');
      temperature.textContent = Number.isFinite(donnees.temperature_2m[index])
        ? formatTemp(donnees.temperature_2m[index], { court: true })
        : '—';
      const probabilite = document.createElement('span');
      probabilite.textContent = Number.isFinite(donnees.precipitation_probability[index])
        ? `${Math.round(donnees.precipitation_probability[index])} %`
        : '— %';
      probabilite.title = t('meteo.proba', { valeur: probabilite.textContent });
      const pluie = document.createElement('span');
      pluie.textContent = Number.isFinite(donnees.rain?.[index])
        ? t('meteo.pluie', { valeur: formatPluie(donnees.rain[index]) })
        : t('meteo.pluie-vide');
      const neige = document.createElement('span');
      neige.textContent = Number.isFinite(donnees.snowfall?.[index])
        ? t('meteo.neige', { valeur: formatNeige(donnees.snowfall[index]) })
        : t('meteo.neige-vide');
      if (donnees.snowfall?.[index] >= 0.05) {
        neige.className = 'meteo-neige';
        neige.replaceChildren(creerFlocon(), formatNeige(donnees.snowfall[index]));
      }
      const vent = document.createElement('span');
      vent.textContent = Number.isFinite(donnees.wind_gusts_10m?.[index])
        ? t('meteo.rafales-court', { valeur: formatVent(donnees.wind_gusts_10m[index]) })
        : Number.isFinite(donnees.wind_speed_10m?.[index])
          ? t('meteo.vent', { valeur: formatVent(donnees.wind_speed_10m[index]) })
          : t('meteo.vent-vide');
      carte.append(heureLocale, symbole, temperature, probabilite, pluie, neige, vent);
      heures.appendChild(carte);
    }

    horaire.hidden = heures.childElementCount === 0;
    frise.definir({ hourly: donnees, rangs: indices, altitude: altitudeLieu, garderHeure: true });
    marquerCarte(frise.heureLue(), false);
  }

  // Carte de l'heure lue sur la frise : soulignée, et amenée à l'écran si on lit la frise
  function marquerCarte(index, amener) {
    let cible = null;
    for (const carte of heures.children) {
      const lue = carte.dataset.index === String(index);
      carte.classList.toggle('lue', lue);
      if (lue) cible = carte;
    }
    if (!cible || !amener) return;
    // Défilement horizontal seulement : le panneau ne doit pas sauter
    const gauche = cible.offsetLeft - heures.offsetLeft - (heures.clientWidth - cible.offsetWidth) / 2;
    heures.scrollTo({ left: Math.max(0, gauche), behavior: 'smooth' });
  }

  function formaterJour(date) {
    const valeur = new Date(`${date}T12:00:00`);
    return formatDate(valeur, { weekday: 'long', day: 'numeric', month: 'long' });
  }

  function afficherJours(donnees) {
    const champsJournaliers = [
      'time',
      'weather_code',
      'temperature_2m_min',
      'temperature_2m_max',
      'precipitation_probability_max',
      'wind_speed_10m_max',
    ];
    const daily = donnees?.daily;
    if (
      !champsJournaliers.every((champ) =>
        Array.isArray(daily?.[champ]) && daily[champ].length >= 5
      )
    ) {
      throw new Error(t('meteo.jours-incomplets'));
    }
    if (!champsJournaliers.every((champ) => daily[champ].length === daily.time.length)) {
      throw new Error(t('meteo.jours-incoherents'));
    }

    previsionsJournalieres = daily;
    jours.replaceChildren();
    const heuresPrevues = previsionsHoraires?.time ?? [];
    for (let index = 0; index < 5; index += 1) {
      const date = daily.time[index];
      const bouton = document.createElement('button');
      bouton.type = 'button';
      bouton.className = 'meteo-jour';
      bouton.dataset.date = date;
      bouton.setAttribute('aria-pressed', String(date === dateSelectionnee));
      const minimum = Number.isFinite(daily.temperature_2m_min[index])
        ? formatTemp(daily.temperature_2m_min[index], { court: true })
        : '—';
      const maximum = Number.isFinite(daily.temperature_2m_max[index])
        ? formatTemp(daily.temperature_2m_max[index], { court: true })
        : '—';
      const probabilitePluie = Number.isFinite(daily.precipitation_probability_max[index])
        ? Math.round(daily.precipitation_probability_max[index])
        : null;
      // Neige du jour, heures passées d'aujourd'hui exclues : le même total que la frise de ce jour
      const neigeJour = cumulNeige(previsionsHoraires?.snowfall, indicesHeures(heuresPrevues, heureActuelle || '', date));
      const ilNeige = neigeJour >= 0.1;
      bouton.setAttribute(
        'aria-label',
        t('meteo.jour-aria', {
          jour: formaterJour(date),
          description: descriptionMeteo(daily.weather_code[index]),
          min: minimum,
          max: maximum,
          pluie: probabilitePluie === null ? t('meteo.indisponible') : t('meteo.pour-cent', { n: probabilitePluie }),
        }) + (ilNeige ? `, ${t('frise.neige-cumul', { neige: formatCumulNeige(neigeJour) })}` : '')
      );

      const nom = document.createElement('span');
      nom.className = 'meteo-jour-nom';
      nom.textContent = index === 0 ? t('meteo.aujourdhui') : nomJour(new Date(`${date}T12:00:00`), 'short');
      const icone = creerIconeMeteo(daily.weather_code[index]);
      icone.classList.add('meteo-jour-icone');
      const temperature = document.createElement('strong');
      temperature.className = 'meteo-jour-temperature';
      temperature.textContent = `${minimum} / ${maximum}`;
      const pluie = document.createElement('span');
      pluie.className = 'meteo-jour-pluie';
      pluie.textContent = probabilitePluie === null ? t('meteo.pluie-vide') : t(ilNeige ? 'meteo.risque-pourcent' : 'meteo.pluie-pourcent', { n: probabilitePluie });
      const vent = document.createElement('span');
      vent.className = 'meteo-jour-vent';
      vent.textContent = Number.isFinite(daily.wind_speed_10m_max[index])
        ? t('meteo.vent', { valeur: formatVent(daily.wind_speed_10m_max[index]) })
        : t('meteo.vent-vide');
      bouton.append(nom, icone, temperature);
      if (ilNeige) {
        const neige = document.createElement('span');
        neige.className = 'meteo-neige';
        neige.append(creerFlocon(), formatCumulNeige(neigeJour));
        bouton.append(neige);
      }
      bouton.append(pluie, vent);
      jours.appendChild(bouton);
    }

    sectionJours.hidden = false;
  }

  function selectionnerJour(date) {
    if (!previsionsHoraires || !previsionsJournalieres) return;
    dateSelectionnee = dateSelectionnee === date ? null : date;
    for (const bouton of jours.querySelectorAll('.meteo-jour')) {
      bouton.setAttribute('aria-pressed', String(bouton.dataset.date === dateSelectionnee));
    }
    const debut = dateSelectionnee
      ? dateSelectionnee === heureActuelle.slice(0, 10)
        ? heureActuelle
        : `${dateSelectionnee}T00:00`
      : heureActuelle;
    afficherHeures(previsionsHoraires, debut, dateSelectionnee);
    majSoleil();
  }

  function afficherPrevisions(donnees) {
    const hourly = donnees?.hourly;
    const champsHoraires = [
      'time',
      'temperature_2m',
      'precipitation_probability',
      'precipitation',
      'rain',
      'snowfall',
      'weather_code',
    ];
    if (
      !donnees?.current ||
      typeof donnees.current.time !== 'string' ||
      !Number.isFinite(donnees.current.temperature_2m) ||
      !champsHoraires.every((champ) =>
        Array.isArray(hourly?.[champ]) && hourly[champ].length > 0
      )
    ) {
      throw new Error(t('meteo.incompletes'));
    }
    const longueurHoraire = hourly.time.length;
    if (!champsHoraires.every((champ) => hourly[champ].length === longueurHoraire)) {
      throw new Error(t('meteo.incoherentes'));
    }

    const actuel = donnees.current;
    heureActuelle = actuel.time;
    decalageLieu = Number.isFinite(donnees.utc_offset_seconds) ? donnees.utc_offset_seconds / 60 : null;
    previsionsHoraires = hourly;
    altitudeLieu = Number.isFinite(donnees.elevation) ? donnees.elevation : null;
    majLieu();

    actuelle.replaceChildren();
    const condition = document.createElement('p');
    condition.className = 'meteo-condition';
    condition.textContent = descriptionMeteo(actuel.weather_code);
    const temperature = document.createElement('p');
    temperature.className = 'meteo-temperature';
    temperature.textContent = formatTemp(actuel.temperature_2m, { court: true });
    // Sa couleur dit d'un coup d'œil s'il fait froid ou chaud, comme dans la frise
    const teinte = couleurTemperature(actuel.temperature_2m);
    if (teinte) temperature.style.color = teinte;
    const details = document.createElement('div');
    details.className = 'meteo-details';

    const indexHeureActuelle = hourly.time.findIndex((heure) => heure >= actuel.time);
    const valeurs = [
      [t('meteo.altitude'), Number.isFinite(donnees.elevation) ? formatAltitude(donnees.elevation) : '—'],
      [t('meteo.ressenti'), Number.isFinite(actuel.apparent_temperature) ? formatTemp(actuel.apparent_temperature) : '—'],
      [t('meteo.vent-label'), Number.isFinite(actuel.wind_speed_10m) ? `${formatVent(actuel.wind_speed_10m)} ${formaterDirection(actuel.wind_direction_10m)}` : '—'],
      [t('meteo.rafales'), Number.isFinite(actuel.wind_gusts_10m) ? formatVent(actuel.wind_gusts_10m) : '—'],
      [t('meteo.precipitations'), Number.isFinite(actuel.precipitation) ? formatPluie(actuel.precipitation) : '—'],
      [t('meteo.congelation'), Number.isFinite(hourly.freezing_level_height?.[indexHeureActuelle]) ? formatAltitude(hourly.freezing_level_height[indexHeureActuelle]) : '—'],
    ];

    for (const [label, valeur] of valeurs) {
      const ligne = document.createElement('div');
      ligne.className = 'meteo-detail';
      const cle = document.createElement('span');
      cle.textContent = label;
      const contenu = document.createElement('strong');
      contenu.textContent = valeur;
      ligne.append(cle, contenu);
      details.appendChild(ligne);
    }

    actuelle.append(condition, temperature, details);
    actuelle.hidden = false;
    afficherJours(donnees);
    afficherHeures(hourly, actuel.time);
    majSoleil();
    statut.classList.remove('erreur');
    poser(statut, 'meteo.actualise', { heure: heureCourte(new Date(actuel.time)) });
  }

  async function chargerPrevisions() {
    if (!position || !actif) return;
    controleur?.abort();
    const requete = new AbortController();
    controleur = requete;
    let delaiDepasse = false;
    const minuteurDelai = setTimeout(() => {
      delaiDepasse = true;
      requete.abort();
    }, DELAI_PREVISIONS);
    statut.classList.remove('erreur');
    poser(statut, 'meteo.chargement');
    boutonReessayer.hidden = true;
    panneau.setAttribute('aria-busy', 'true');
    actuelle.hidden = true;
    sectionJours.hidden = true;
    horaire.hidden = true;
    previsionsHoraires = null;
    previsionsJournalieres = null;
    dateSelectionnee = null;
    decalageLieu = null;
    majSoleil();
    majLieu();
    afficherCoordonnees(position);
    void chargerCodePostal(position, requete);
    const marqueurPosition = [position.longitude, position.latitude];
    if (!marqueur) {
      pin = creerPinSeul('meteo');
      marqueur = new Marker({ element: pin.element, anchor: 'bottom', offset: DECALAGE_PIN });
    }
    marqueur.setLngLat(marqueurPosition).addTo(map);
    majPin();

    const params = new URLSearchParams({
      latitude: String(position.latitude),
      longitude: String(position.longitude),
      current: 'temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m',
      hourly: 'temperature_2m,precipitation_probability,precipitation,rain,snowfall,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,cape,cloud_cover_low,freezing_level_height',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max',
      forecast_days: '5',
      timezone: 'auto',
    });

    try {
      const reponse = await fetch(`${API_PREVISIONS}?${params}`, { signal: requete.signal });
      if (requete.signal.aborted || controleur !== requete || !actif) return;
      if (!reponse.ok) throw erreurHttp(reponse);
      const donnees = await reponse.json();
      if (requete.signal.aborted || controleur !== requete || !actif) return;
      afficherPrevisions(donnees);
      dernieresDonnees = donnees;
      const dateEnregistree = dateHorsLigne(reponse);
      if (dateEnregistree) poser(statut, 'meteo.sans-reseau', { date: texteDonneesDu(dateEnregistree) });
    } catch (erreur) {
      if (controleur !== requete || !actif || (requete.signal.aborted && !delaiDepasse)) return;
      statut.classList.add('erreur');
      const message = delaiDepasse ? t('meteo.trop-long') : messageErreur(erreur);
      if (estHorsLigne()) poser(statut, 'meteo.hors-ligne');
      else poser(statut, 'meteo.erreur', { message });
      boutonReessayer.hidden = false;
      console.warn('Chargement des prévisions météo impossible :', erreur);
    } finally {
      clearTimeout(minuteurDelai);
      if (controleur === requete) panneau.setAttribute('aria-busy', 'false');
    }
  }

  // ---------- Recherche d'un lieu par son nom ----------
  // Photon, limité aux lieux habités : la carte suit le lieu choisi, qui devient le point des prévisions
  let minuteurRecherche = null;
  let controleurRecherche = null;
  let resultatsRecherche = [];

  function fermerRecherche() {
    clearTimeout(minuteurRecherche);
    controleurRecherche?.abort();
    controleurRecherche = null;
    listeRecherche.hidden = true;
    listeRecherche.replaceChildren();
    champRecherche.setAttribute('aria-expanded', 'false');
    resultatsRecherche = [];
  }

  function messageRecherche(texte, attente = false) {
    const bloc = document.createElement('div');
    bloc.className = 'rando-attente';
    if (attente) {
      const roue = document.createElement('span');
      roue.className = 'rech-attente';
      bloc.append(roue);
    }
    bloc.append(texte);
    listeRecherche.replaceChildren(bloc);
    listeRecherche.hidden = false;
    champRecherche.setAttribute('aria-expanded', 'true');
  }

  function choisirLieu(feature) {
    const [longitude, latitude] = feature.geometry.coordinates;
    fermerRecherche();
    champRecherche.value = '';
    champRecherche.blur();
    annulerSelection();
    position = { longitude, latitude };
    positionChoisie = true;
    ecrire(METEO_LOCATION, position);
    // Sur téléphone, le panneau couvre le bas de la carte : le repère se pose au milieu de ce qui reste visible
    const carte = map.getContainer().getBoundingClientRect();
    const haut = panneau.getBoundingClientRect().top;
    const cache = haut > carte.top && haut < carte.bottom ? carte.bottom - haut : 0;
    map.flyTo({ center: [longitude, latitude], offset: [0, -cache / 2], zoom: Math.max(map.getZoom(), 10), duration: 1200, essential: true });
    chargerPrevisions();
  }

  function afficherResultats() {
    if (!resultatsRecherche.length) {
      messageRecherche(t('meteo.recherche-vide'));
      return;
    }
    listeRecherche.replaceChildren(...resultatsRecherche.map((feature, i) => {
      const p = feature.properties ?? {};
      const ligne = document.createElement('div');
      ligne.className = 'rando-item';
      ligne.id = `meteo-lieu-${i}`;
      ligne.setAttribute('role', 'option');
      const textes = document.createElement('div');
      textes.className = 'rando-item-textes';
      const nom = document.createElement('div');
      nom.className = 'rando-item-nom';
      nom.textContent = p.name;
      const sous = document.createElement('div');
      sous.className = 'rando-item-sous';
      sous.textContent = [p.postcode, p.county ?? p.state, p.country].filter(Boolean).join(' · ');
      textes.append(nom, sous);
      ligne.append(textes);
      ligne.addEventListener('click', () => choisirLieu(feature));
      return ligne;
    }));
    listeRecherche.hidden = false;
    champRecherche.setAttribute('aria-expanded', 'true');
  }

  async function chercherLieu(texte) {
    controleurRecherche?.abort();
    const requete = new AbortController();
    controleurRecherche = requete;
    messageRecherche(t('meteo.recherche-attente'), true);
    const centre = map.getCenter();
    const params = new URLSearchParams({
      q: texte,
      limit: '6',
      lang: langue(),
      lat: centre.lat.toFixed(3),
      lon: centre.lng.toFixed(3),
      osm_tag: 'place',
    });
    try {
      const reponse = await requeteReseau(`${API_RECHERCHE_GEOCODAGE}?${params}`, { signal: requete.signal });
      if (!reponse.ok) throw erreurHttp(reponse);
      const donnees = await reponse.json();
      if (controleurRecherche !== requete) return;
      resultatsRecherche = (donnees?.features ?? []).filter((f) => f?.properties?.name && f.geometry?.coordinates?.length === 2);
      afficherResultats();
    } catch (erreur) {
      if (controleurRecherche !== requete) return;
      console.warn('Recherche météo :', erreur);
      messageRecherche(t('meteo.recherche-erreur', { message: messageErreur(erreur) }));
    }
  }

  champRecherche.addEventListener('input', () => {
    clearTimeout(minuteurRecherche);
    const texte = champRecherche.value.trim();
    if (texte.length < 2) {
      fermerRecherche();
      return;
    }
    minuteurRecherche = setTimeout(() => void chercherLieu(texte), 350);
  });
  champRecherche.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && resultatsRecherche.length) {
      event.preventDefault();
      choisirLieu(resultatsRecherche[0]);
    } else if (event.key === 'Escape') {
      fermerRecherche();
      champRecherche.value = '';
    }
  });

  boutonChoisir.addEventListener('click', choisirSurCarte);
  boutonReessayer.addEventListener('click', () => void chargerPrevisions());
  // Prévisions en échec pendant une coupure : rechargées dès le retour du réseau
  auRetourDuReseau(() => {
    if (actif && statut.classList.contains('erreur')) void chargerPrevisions();
  });
  const suivreCentre = () => {
    annulerSelection();
    positionChoisie = false;
    position = centreCarte();
    ecrire(METEO_LOCATION, null);
    chargerPrevisions();
  };
  boutonCentre.addEventListener('click', suivreCentre);
  boutonModeCentre.addEventListener('click', () => {
    // Déjà sur le centre, et la carte n'a pas bougé : rien à recharger
    if (!positionChoisie && !selectionEnCours && boutonCentre.hidden) return;
    suivreCentre();
  });
  map.on('moveend', majLieu);
  // Raccourci « Prévisions détaillées » de la fiche d'un point
  window.addEventListener('montis:meteo-ici', (event) => {
    const { longitude, latitude } = event.detail || {};
    if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return;
    annulerSelection();
    position = { longitude, latitude };
    positionChoisie = true;
    ecrire(METEO_LOCATION, position);
    if (actif) chargerPrevisions();
  });
  heures.addEventListener('click', (event) => {
    const carte = event.target.closest('.meteo-heure');
    if (!carte) return;
    frise.placerHeure(Number(carte.dataset.index));
    marquerCarte(Number(carte.dataset.index), false);
  });
  jours.addEventListener('click', (event) => {
    const bouton = event.target.closest('.meteo-jour');
    if (bouton) selectionnerJour(bouton.dataset.date);
  });

  // Unités ou langue : on réaffiche les dernières prévisions reçues, sans les redemander
  let dernieresDonnees = null;
  surPreferences((detail) => {
    majModeLieu();
    majLieu();
    soleil.rafraichir();
    if (!dernieresDonnees || actuelle.hidden) return;
    const cleStatut = statut.dataset.i18n;
    const variablesStatut = statut.dataset.i18nVars;
    const jourGarde = dateSelectionnee;
    afficherPrevisions(dernieresDonnees);
    // Le statut garde son message (hors ligne, erreur…), dans la nouvelle langue
    if (cleStatut) poser(statut, cleStatut, variablesStatut ? JSON.parse(variablesStatut) : undefined);
    if (jourGarde) {
      dateSelectionnee = null;
      selectionnerJour(jourGarde);
    }
  });

  return {
    id: 'meteo-locale',
    labelCle: 'meteo.titre',
    icone: 'meteo',
    panneau,
    activer() {
      actif = true;
      if (!positionChoisie) position = centreCarte();
      chargerPrevisions();
      clearInterval(minuteurSoleil);
      minuteurSoleil = setInterval(() => soleil.rafraichir(), 60000);
    },
    desactiver() {
      actif = false;
      clearInterval(minuteurSoleil);
      annulerSelection();
      fermerRecherche();
      controleur?.abort();
      marqueur?.remove();
      marqueur = null;
    },
  };
}
