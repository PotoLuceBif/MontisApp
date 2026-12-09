// Panorama des sommets (lot 4.1) : vue 3D à hauteur d'yeux depuis sa position, orientée comme le téléphone,
// avec le nom des sommets visibles ; ou les mêmes noms posés sur l'image de la caméra.
// Chargé au premier appui sur le bouton Panorama (menu.js). Tout ce qui est changé sur la carte
// (mode, relief, caméra, textes, gestes) est rétabli en quittant.
import { etat } from './options-carte.js';
import { bloquerFiches } from './fiche.js';
import { choisirEndroit } from './choix-endroit.js';
import { poser, poserAttribut, t } from './i18n.js';
import { surPreferences } from './preferences.js';
import { lire, ecrire } from './reglages.js';
import { formatAltitude, formatDistance } from './unites.js';
import { messageErreur } from './requete.js';
import { auRetourDuReseau } from './hors-ligne.js';
import { capBoussole } from './guidage-calcul.js';
import { altitudeRelief } from './relief-donnees.js';
import { chargerSommets, chargerRelief, DISTANCE_MAX } from './panorama-donnees.js';
import {
  passageAstre,
  angleApparent, champHorizontal, choisirDepart, choisirEtiquettes, cretesCap, leverCoucherReels, profilHorizon, trajetAstre, directionCamera, ecartCap, estVisible,
  importanceSommet, pointA, pointCardinal, projeter, relierCretes, declinaisonMagnetique, roulisCamera, lisserCap, directionVers, surelevation3D, angleMaxRelief,
} from './panorama-calcul.js';
import { calerHorizon, carteBords, partieVisible } from './horizon-calage.js';
import { COUCHES_BATIMENTS } from './style-montis.js';

const HAUTEUR_YEUX = 2; // m au-dessus du relief
const VISEE = 3000; // m : point visé par la caméra 3D, dans la direction du regard
// En 3D, l'œil passe un peu au-dessus des yeux (4 à 20 m selon la pente, `surelevation3D`) : sur une pente, le versant
// tout proche, dessiné en tuiles grossières, remplissait le bas de l'écran. La visibilité des sommets reste calculée à
// hauteur d'homme
const SURELEVATION_3D = 20; // tant que le relief autour n'est pas lu
const INCLINAISON_MIN = -40;
const INCLINAISON_MAX = 35;
const INCLINAISON_MAX_CIEL = 88; // vue au sol de Soleil et Lune : on lève les yeux jusqu'au zénith
const CHAMP_3D_HORIZONTAL = 60; // degrés : champ visé en 3D, borné en hauteur
const CHAMP_3D_MAX = 75;
const CHAMP_CAMERA_DEFAUT = 67; // degrés sur le grand côté de l'image (objectif principal d'un téléphone)
const ECART_NOMS = 13; // px entre deux noms inclinés voisins : ils peuvent se frôler
const HAUTEUR_NOMS = 150; // px gardés au-dessus de la ligne des noms, sous l'en-tête
const PAS_CRETES = 0.5; // degrés entre deux rayons des lignes de crête
// En 3D, la carte de MapLibre est fiable jusqu'à une douzaine de kilomètres ; au-delà, elle s'aplatit et s'efface. Les
// crêtes plus lointaines sont dessinées par Montis en silhouettes, avec la courbure de la Terre (4 décembre 2026)
const PROCHE_3D = 12000;
// Ciel de la carte transparent pendant Horizon : le ciel (et les silhouettes lointaines) est peint derrière elle
const CIEL_TRANSPARENT = {
  'sky-color': 'rgba(0, 0, 0, 0)',
  'horizon-color': 'rgba(0, 0, 0, 0)',
  'fog-color': 'rgba(0, 0, 0, 0)',
  'sky-horizon-blend': 0,
  'horizon-fog-blend': 0,
  'fog-ground-blend': 1,
  'atmosphere-blend': 0,
};
const ABSENCE_BOUSSOLE = 1500; // ms sans mesure : pas de boussole
const SVG = 'http://www.w3.org/2000/svg';

let ouvert = null;

export const fermerPanorama = () => ouvert?.fermer();

// Position du téléphone, seulement si la permission est déjà donnée (pas de demande surprise au lancement)
async function positionAutorisee() {
  try {
    const permission = await navigator.permissions?.query({ name: 'geolocation' });
    return permission?.state === 'granted';
  } catch {
    return false;
  }
}
// Position fraîche et précise pour regarder d'ici (2 décembre 2026, retour du terrain : « comme si je n'étais pas à
// la bonne position ») : jamais celle en cache, la meilleure mesure du GPS en 10 s au plus, arrêtée dès ±15 m.
// Une erreur de 500 m (l'ancien seuil) décale de plus de 10° un sommet à 2 km. `suivre(precision)` : à chaque mesure.
// → { lng, lat, precision, gps: true }, null sans position, ou { trop: precision } si elle reste trop imprécise
export const PRECISION_HORIZON = 150; // m
const lirePosition = (suivre = () => {}) => new Promise((resolu) => {
  if (!navigator.geolocation) return resolu(null);
  let meilleure = null;
  let fini = false;
  const finir = () => {
    if (fini) return;
    fini = true;
    navigator.geolocation.clearWatch(suivi);
    clearTimeout(delai);
    if (!meilleure) return resolu(null);
    resolu(meilleure.precision <= PRECISION_HORIZON ? meilleure : { trop: meilleure.precision });
  };
  const suivi = navigator.geolocation.watchPosition(
    ({ coords }) => {
      if (!meilleure || coords.accuracy < meilleure.precision) {
        meilleure = { lng: coords.longitude, lat: coords.latitude, precision: coords.accuracy, gps: true };
        suivre(coords.accuracy);
      }
      if (coords.accuracy <= 15) finir();
    },
    () => { if (!meilleure) finir(); },
    { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 },
  );
  const delai = setTimeout(finir, 10000);
});

// Petite fenêtre « Où veux-tu regarder ? » : choisir sur la carte, ou sa position. `ici` : la position est déjà
// autorisée, le bouton dit « Là où je suis » et passe en premier choix
export function demanderLieu(map, relancer, { ici = false } = {}) {
  document.querySelector('.demande-lieu')?.remove();
  const fenetre = document.createElement('div');
  fenetre.className = 'demande-lieu';
  fenetre.setAttribute('role', 'dialog');
  fenetre.innerHTML = `
    <strong></strong>
    <p class="demande-lieu-texte"></p>
    <div class="demande-lieu-actions">
      <button type="button" class="demande-lieu-carte"></button>
      <button type="button" class="demande-lieu-position"></button>
    </div>
    <p class="demande-lieu-message" role="status" hidden></p>
    <button type="button" class="demande-lieu-annuler"></button>
  `;
  poser(fenetre.querySelector('strong'), 'lieu.question');
  poser(fenetre.querySelector('.demande-lieu-texte'), ici ? 'lieu.texte-ici' : 'lieu.texte');
  poser(fenetre.querySelector('.demande-lieu-carte'), 'lieu.toucher-carte');
  poser(fenetre.querySelector('.demande-lieu-position'), ici ? 'lieu.ma-position' : 'lieu.activer-position');
  fenetre.classList.toggle('position-ici', ici);
  poser(fenetre.querySelector('.demande-lieu-annuler'), 'panorama.annuler');
  const message = fenetre.querySelector('.demande-lieu-message');
  const fermer = () => fenetre.remove();
  fenetre.querySelector('.demande-lieu-annuler').addEventListener('click', fermer);
  fenetre.querySelector('.demande-lieu-carte').addEventListener('click', () => {
    fermer();
    choisirEndroit(map, { valider: relancer });
  });
  fenetre.querySelector('.demande-lieu-position').addEventListener('click', async (event) => {
    const bouton = event.currentTarget;
    bouton.disabled = true;
    poser(message, 'lieu.recherche-position');
    message.hidden = false;
    const lieu = await lirePosition((precision) => poser(message, 'lieu.precision', { n: Math.round(precision) }));
    bouton.disabled = false;
    if (!lieu) {
      poser(message, 'lieu.position-indisponible');
      return;
    }
    if (lieu.trop) {
      poser(message, 'lieu.trop-imprecise', { n: Math.round(lieu.trop) });
      return;
    }
    fermer();
    map.jumpTo({ center: lieu });
    relancer(lieu);
  });
  document.body.appendChild(fenetre);
}

// Horizon et la vue au sol demandent toujours où regarder (décision du propriétaire du 27 novembre 2026 : sinon,
// position autorisée, on partait chez soi alors que la carte montrait ailleurs) ; sa position en premier choix
export async function ouvrirAuBonEndroit(map, relancer) {
  demanderLieu(map, relancer, { ici: await positionAutorisee() });
}

export async function ouvrirPanorama(map, options = {}) {
  if (ouvert) return;
  ouvert = creerPanorama(map, options);
  await ouvert.demarrer();
}

// options : boussole (promesse de la permission iOS), point ({ lng, lat } : « Horizon d'ici » de la fiche du point),
// retour (appelé en quittant : la fiche revient), ciel (vue au sol de Soleil et Lune, soleil-lune.js) :
// { trajets() → { cle, debut, fin, soleil(t), lune(t) } (positions vraies ; points toutes les 5 min depuis minuit du lieu),
//   instant(), heure(t),
//   abonner(f) → désabonnement, surLevers({ soleil, lune }) : vrais levers et couchers derrière le relief }
// Avec ciel : pas de noms de sommets, les crêtes et les trajectoires des astres ; pas de caméra
function creerPanorama(map, { boussole: permissionBoussole, point = null, retour = null, ciel = null }) {
  const avant = {
    camera: { center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() },
    mode3D: !!etat.mode3D,
    exageration: etat.exageration,
    champ: map.getVerticalFieldOfView(),
    centreAuSol: map.getCenterClampedToGround(),
    marges: map.getPadding(),
    ciel: etat.cielImpose,
  };
  const textesCaches = new Set();
  const inclinaisonMax = ciel ? INCLINAISON_MAX_CIEL : INCLINAISON_MAX;

  // ---------- Interface ----------
  const racine = document.createElement('div');
  racine.id = 'panorama';
  racine.innerHTML = `
    <video class="pano-video" playsinline muted autoplay hidden></video>
    <svg class="pano-traits" aria-hidden="true"><g class="pano-cretes"></g><g class="pano-astres"></g><g class="pano-reperes"></g></svg>
    <div class="pano-etiquettes"></div>
    <header class="pano-entete">
      <button type="button" class="pano-fermer"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
      <div class="pano-titre">
        <strong></strong>
        <button type="button" class="pano-lieu" disabled><span></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4 3 8l4 4M3 8h13M17 20l4-4-4-4M21 16H8"/></svg></button>
      </div>
      <button type="button" class="pano-choisir"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s6-5.3 6-10.5a6 6 0 1 0-12 0C6 15.7 12 21 12 21Z"/><path d="M12 7.5v6M9 10.5h6"/></svg><span></span></button>
      <div class="pano-modes" role="group" hidden>
        <button type="button" data-mode="3d" aria-pressed="true">3D</button>
        <button type="button" data-mode="camera" aria-pressed="false"></button>
      </div>
    </header>
    <p class="pano-etat" role="status"></p>
    <footer class="pano-pied">
      <div class="pano-fiche" hidden>
        <div><strong></strong><span></span></div>
        <button type="button" class="pano-fiche-fermer"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
      </div>
      <div class="pano-reglages">
        <button type="button" class="pano-boussole" aria-pressed="false">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m12 6 2.5 6h-5L12 6Z" class="plein"/><path d="m12 18-2.5-6h5L12 18Z"/></svg>
          <span></span>
        </button>
        <button type="button" class="pano-calage" hidden data-etat="recherche"><i aria-hidden="true"></i><span></span></button>
        <button type="button" class="pano-diagnostic" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-2.5h6L17 8h3v11H4Z"/><circle cx="12" cy="13" r="3.5"/></svg></button>
        <button type="button" class="pano-recalage" hidden>
          <span></span>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4"/></svg>
        </button>
      </div>
      <div class="pano-cap"><span class="pano-cap-valeur"></span></div>
      <div class="pano-regle" aria-hidden="true"><div class="pano-regle-bande"></div></div>
      <p class="pano-credit">© OpenStreetMap</p>
    </footer>
  `;
  const $ = (s) => racine.querySelector(s);
  const video = $('.pano-video');
  const traits = $('.pano-traits');
  const calqueCretes = $('.pano-cretes');
  // Silhouettes lointaines : derrière la carte 3D (entre le fond de #map et sa toile), le ciel de la carte rendu
  // transparent. Le relief proche les cache donc là où il dépasse ; elles ne se voient que dans le ciel de la carte
  const lointain = document.createElementNS(SVG, 'svg');
  lointain.setAttribute('class', 'pano-lointain');
  lointain.setAttribute('aria-hidden', 'true');
  const calqueSilhouettes = document.createElementNS(SVG, 'g');
  lointain.appendChild(calqueSilhouettes);
  const calqueReperes = $('.pano-reperes');
  const calqueAstres = $('.pano-astres');
  const calqueEtiquettes = $('.pano-etiquettes');
  const fiche = $('.pano-fiche');
  const modes = $('.pano-modes');
  const etatTexte = $('.pano-etat');
  const lieuTexte = $('.pano-lieu');
  const boutonBoussole = $('.pano-boussole');
  const boutonRecalage = $('.pano-recalage');
  const boutonCalage = $('.pano-calage');
  const boutonDiagnostic = $('.pano-diagnostic');
  poserAttribut(boutonDiagnostic, 'aria-label', 'panorama.diagnostic');
  boutonDiagnostic.addEventListener('click', () => capturerDiagnostic());
  // Pendant que le calage automatique travaille, « Recalé de +5° » ferait doublon : caché
  let recalageMasque = false;
  const bande = $('.pano-regle-bande');
  const capTexte = $('.pano-cap-valeur');
  // Règle des caps : trois tours (−360° à 720°), pour glisser sans à-coup au passage du nord
  for (let a = -360; a <= 720; a += 15) {
    const marque = document.createElement('span');
    const cardinal = ((a % 360) + 360) % 360;
    marque.className = cardinal % 45 === 0 ? 'cardinal' : '';
    marque.style.left = `${(a + 360) * 4}px`;
    marque.dataset.cap = cardinal;
    bande.appendChild(marque);
  }
  const majRegle = () =>
    bande.querySelectorAll('span').forEach((m) => {
      const cap = Number(m.dataset.cap);
      m.textContent = cap % 45 === 0 ? t(`cardinal.${pointCardinal(cap)}`) : String(cap);
    });
  majRegle();
  poser($('.pano-titre strong'), ciel ? 'ciel.vue-titre' : 'panorama.titre');
  poserAttribut($('.pano-fermer'), 'aria-label', 'panorama.fermer');
  poser($('.pano-choisir span'), 'panorama.changer-endroit');
  poserAttribut($('.pano-modes'), 'aria-label', 'panorama.vue');
  poser($('[data-mode="camera"]'), 'panorama.camera');
  poser($('.pano-boussole span'), 'panorama.boussole');
  poserAttribut(boutonRecalage, 'aria-label', 'panorama.annuler-recalage');
  poserAttribut(lieuTexte, 'title', 'panorama.changer-lieu');
  poserAttribut($('.pano-fiche-fermer'), 'aria-label', 'panorama.fermer-fiche');

  // ---------- État ----------
  // { lng, lat, sol, altitude, camera, source: 'point' | 'gps' | 'centre' }. `altitude` (yeux, pour tous les calculs)
  // ne bouge plus une fois posée ; `camera` (yeux de la vue 3D) suit le relief affiché. Avant, la 3D relevait
  // `altitude` pendant que les crêtes se calculaient, cap par cap : la ligne faisait des marches entre les caps
  // calculés avant et après
  let observateur = null;
  let depart = null; // choisirDepart, avec les lieux possibles
  let chargement = null; // AbortController du chargement en cours (un changement de lieu l'interrompt)
  let echec = null; // lieu dont le chargement a échoué (relancé au retour du réseau)
  let sommets = []; // visibles, avec cap, distance, angle (avec et sans courbure)
  let cretes = []; // lignes de crête visibles : [{ points: [{ cap, d, h }], horizon, trace }]
  let relief = null;
  let choisi = null; // sommet touché : sa fiche en bas
  let mode = '3d';
  let flux = null;
  // Champ de l'objectif : fixe. Pincer l'agrandissait avant (jusqu'à 110°, gardé dans `panorama-champ`) : noms et
  // crêtes ne tombaient plus sur l'image, et le calage ne trouvait plus rien (essai du 9 décembre 2026, 67° vérifié
  // sur ses photos)
  const champCamera = CHAMP_CAMERA_DEFAUT;
  let champ3d = null;
  // Regard : capteur (boussole) + recalage au doigt, ou regard libre au doigt sans boussole
  let suivreBoussole = false;
  let capteur = null; // { cap, inclinaison }
  let decalageIOS = null;
  let derniereMesure = 0;
  let conseilCalibrage = -Infinity;
  // Recalage au doigt : gardé d'une ouverture à l'autre (l'écart d'une boussole tient au téléphone, 2 décembre 2026)
  let recalage = { cap: Number(lire('panorama-recalage', 0)) || 0, inclinaison: 0 };
  // Nord magnétique → vrai nord, au lieu regardé (posé au chargement du lieu)
  let declinaison = declinaisonMagnetique(avant.camera.center.lat, avant.camera.center.lng);
  let libre = { cap: avant.camera.bearing, inclinaison: 0 };
  let message = { cle: null, variables: null };
  const elements = new Map(); // id → étiquette
  let image = 0;
  let derniereCamera = '';
  let imagesDessinees = 0;
  let derniereVue = null; // { vue, roulis } de la dernière image, pour la capture de diagnostic

  // Une information (pas une erreur) s'efface d'elle-même après `duree` ms
  let effacement = 0;
  const afficherEtat = (cle, variables = null, duree = 0) => {
    clearTimeout(effacement);
    message = { cle, variables };
    etatTexte.hidden = !cle;
    if (cle) etatTexte.textContent = t(cle, variables);
    if (cle && duree) effacement = setTimeout(() => afficherEtat(null), duree);
  };
  // Le lieu, en tête : un appui passe de ta position au centre de la carte, et inversement
  const CLES_LIEU = { gps: 'panorama.ta-position', centre: 'panorama.centre', point: ciel ? 'ciel.au-sol' : 'panorama.point' };
  const majLieu = () => {
    const texte = lieuTexte.querySelector('span');
    lieuTexte.disabled = !depart?.autre;
    // Relief du lieu pas encore lu (ou échoué) : le lieu est choisi, seule son altitude manque
    if (!observateur && echec) return poser(texte, CLES_LIEU[echec], { altitude: '—' });
    if (!observateur) return poser(texte, 'panorama.position');
    const lieu = depart?.lieux?.[observateur.source];
    if (lieu?.gps) {
      poser(texte, 'panorama.ta-position-precision', { altitude: formatAltitude(observateur.sol), precision: Math.round(lieu.precision) });
      return;
    }
    poser(texte, CLES_LIEU[observateur.source], { altitude: formatAltitude(observateur.sol) });
  };

  // Regarder depuis sa position : elle reste suivie tant qu'Horizon est ouvert. Une mesure nettement meilleure, ou un
  // déplacement de plus de 20 m, recharge la vue depuis le bon endroit (au plus toutes les 15 s)
  let suiviPosition = null;
  let dernierRecharge = 0;
  function surPosition({ coords }) {
    const actuel = depart?.lieux?.point;
    if (!observateur || !actuel?.gps || observateur.source !== 'point' || coords.accuracy > 60) return;
    const nouveau = { lng: coords.longitude, lat: coords.latitude, precision: coords.accuracy, gps: true };
    const ecart = directionVers(actuel, nouveau).distance;
    const mieux = coords.accuracy < actuel.precision * 0.6 && ecart > 8;
    if (!mieux && ecart <= Math.max(20, coords.accuracy)) return;
    if (performance.now() - dernierRecharge < 15000) return;
    dernierRecharge = performance.now();
    depart.lieux.point = nouveau;
    charger('point');
  }
  if (point?.gps && navigator.geolocation) {
    suiviPosition = navigator.geolocation.watchPosition(surPosition, () => {}, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
  }
  // Ouvert pendant une coupure : relief et sommets se chargent dès le retour du réseau
  const arretReseau = auRetourDuReseau(() => {
    if (ouvert && depart && echec) charger(echec);
  });
  const arretLangue = surPreferences(() => {
    majLieu();
    majRegle();
    if (message.cle) afficherEtat(message.cle, message.variables);
    elements.forEach((e) => remplirEtiquette(e));
  }, ['langue', 'unites', '*']);

  // Hauteur d'où l'on regarde : les yeux, un peu plus haut en 3D (surelevation3D, selon la pente)
  const yeuxVue = () => (mode === '3d' ? observateur.camera + (observateur.surelevation ?? SURELEVATION_3D) : observateur.altitude);

  // ---------- Regard ----------
  function regard() {
    if (suivreBoussole && capteur) {
      return {
        cap: (capteur.cap + recalage.cap + 360) % 360,
        inclinaison: borner(capteur.inclinaison + recalage.inclinaison, INCLINAISON_MIN, inclinaisonMax),
      };
    }
    return libre;
  }
  const borner = (v, min, max) => Math.min(max, Math.max(min, v));

  function surOrientation(e) {
    const d = directionCamera(e);
    if (!d) return;
    let cap;
    if (Number.isFinite(e.webkitCompassHeading)) {
      // iOS : alpha n'est pas compté depuis le nord ; webkitCompassHeading donne l'écart
      const ecart = ecartCap(e.webkitCompassHeading, capBoussole({ alpha: e.alpha, absolute: true }));
      decalageIOS = decalageIOS === null ? ecart : decalageIOS + ecartCap(ecart, decalageIOS) * 0.05;
      cap = d.cap + decalageIOS;
    } else if (e.absolute || e.type === 'deviceorientationabsolute') cap = d.cap;
    else return; // alpha relatif sans cap : inutilisable
    // iPhone : la boussole dit sa précision ; imprécise (aimant, métal, pas calibrée), on propose le geste en 8
    const precision = e.webkitCompassAccuracy;
    if (Number.isFinite(precision) && (precision < 0 || precision > 25) && performance.now() - conseilCalibrage > 30000) {
      conseilCalibrage = performance.now();
      afficherEtat('panorama.boussole-imprecise', null, 5000);
    }
    // La boussole donne le nord magnétique : vers le vrai nord, celui de la carte et des sommets
    cap += declinaison;
    // Lissage selon le temps écoulé (le rythme des mesures varie d'un téléphone à l'autre) : le tremblement de la
    // main est amorti, un vrai mouvement suivi vite
    const maintenant = performance.now();
    const dt = capteur ? maintenant - derniereMesure : 0;
    const k = 1 - Math.exp(-Math.min(dt, 500) / 140);
    const angleEcran = screen.orientation?.angle ?? window.orientation ?? 0;
    const roulis = roulisCamera(e, angleEcran);
    capteur = {
      cap: lisserCap(capteur?.cap ?? null, cap, dt),
      inclinaison: capteur ? capteur.inclinaison + (d.inclinaison - capteur.inclinaison) * k : d.inclinaison,
      roulis: capteur ? capteur.roulis + ecartCap(roulis, capteur.roulis) * k : roulis,
    };
    if (!derniereMesure && !suivreBoussole) basculerBoussole(true);
    // La caméra n'a de sens qu'avec la boussole : sans elle (ordinateur), seul le regard au doigt reste
    modes.hidden = Boolean(ciel);
    derniereMesure = maintenant;
  }
  const evenementOrientation = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';

  function basculerBoussole(actif) {
    if (actif && !capteur) {
      afficherEtat('panorama.sans-boussole');
      actif = false;
    }
    if (!actif && suivreBoussole) libre = regard(); // le regard reste où il était
    suivreBoussole = actif;
    boutonBoussole.setAttribute('aria-pressed', String(actif));
    majRecalage();
  }

  function majRecalage() {
    ecrire('panorama-recalage', Math.round(recalage.cap * 10) / 10);
    const visible = suivreBoussole && !recalageMasque && (Math.abs(recalage.cap) >= 0.5 || Math.abs(recalage.inclinaison) >= 0.5);
    boutonRecalage.hidden = !visible;
    if (visible) {
      const d = Math.round(recalage.cap);
      poser(boutonRecalage.querySelector('span'), 'panorama.recale', { degres: `${d > 0 ? '+' : ''}${d}` });
    }
  }

  // ---------- Gestes : glisser pour regarder (ou recaler), pincer pour le champ ----------
  const pointeurs = new Map();
  let pincement = null;
  let appui = null; // un appui sans glissé : touche un nom (sa fiche) ou ailleurs (la ferme)
  function surPointeur(e) {
    if (e.type === 'pointerdown' && e.target.closest('button, header, footer')) return;
    if (e.type === 'pointerdown') {
      try { racine.setPointerCapture(e.pointerId); } catch { /* pointeur déjà relâché */ }
      pointeurs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      appui = pointeurs.size === 1 ? { x: e.clientX, y: e.clientY, cible: e.target.closest('.pano-sommet') } : null;
      if (pointeurs.size === 2) {
        const [a, b] = [...pointeurs.values()];
        pincement = { distance: Math.hypot(a.x - b.x, a.y - b.y), champ: champActuel() };
      }
      return;
    }
    const precedent = pointeurs.get(e.pointerId);
    if (!precedent) return;
    if (e.type !== 'pointermove') {
      pointeurs.delete(e.pointerId);
      if (pointeurs.size < 2) pincement = null;
      if (e.type === 'pointerup' && appui) {
        const cle = appui.cible?.dataset.cle;
        const astre = !cle && astreTouche(appui.x, appui.y);
        if (astre) regarderVers(astre);
        else choisir(cle ? sommets.find((s) => s.cle === cle) ?? null : null);
      }
      appui = null;
      return;
    }
    const courant = { x: e.clientX, y: e.clientY };
    pointeurs.set(e.pointerId, courant);
    if (appui && Math.hypot(courant.x - appui.x, courant.y - appui.y) > 8) appui = null;
    if (pincement && pointeurs.size === 2) {
      const [a, b] = [...pointeurs.values()];
      changerChamp(pincement.champ * (pincement.distance / Math.max(20, Math.hypot(a.x - b.x, a.y - b.y))));
      return;
    }
    if (pointeurs.size !== 1) return;
    // Un pixel vaut ce que l'écran couvre : le sommet suit le doigt
    const parPixel = champActuel() / racine.clientHeight;
    const dCap = -(courant.x - precedent.x) * parPixel;
    const dIncl = (courant.y - precedent.y) * parPixel;
    if (suivreBoussole) {
      recalage = { cap: ecartCap(recalage.cap + dCap, 0), inclinaison: borner(recalage.inclinaison + dIncl, -30, 30) };
      majRecalage();
      // Le geste reprend la main : le calage automatique attend qu'on le relance (sinon il défaisait le geste)
      if (mode === 'camera' && calageAuto) majCalage('main');
    } else {
      libre = { cap: (libre.cap + dCap + 360) % 360, inclinaison: borner(libre.inclinaison + dIncl, INCLINAISON_MIN, inclinaisonMax) };
    }
  }
  function surMolette(e) {
    e.preventDefault();
    changerChamp(champActuel() * Math.exp(e.deltaY * 0.001));
  }

  function changerChamp(valeur) {
    // En mode Caméra, l'image filmée ne change pas de champ : rien à faire
    if (mode !== 'camera') {
      champ3d = borner(valeur, 15, CHAMP_3D_MAX);
      map.setVerticalFieldOfView(champ3d);
      // Tout de suite, dans la même image : sinon la caméra reculait d'un coup (jusque dans la montagne derrière)
      if (observateur) placerCamera(regard());
    }
  }

  // Caméra 3D sur les yeux. MapLibre la place d'après centre, zoom et champ : changer le champ (zoom au doigt)
  // ou la taille de l'écran la déplace (de 60° à 30°, elle reculait de 3,5 km). Le champ et la taille font donc
  // partie de la clé. On vise un point en l'air à VISEE m : viser le sol (regard vers le bas) mettait le centre
  // à quelques mètres, au zoom maximal, et la caméra partait de travers.
  function placerCamera(r) {
    const canvas = map.getCanvas();
    const cle = [
      r.cap.toFixed(2), r.inclinaison.toFixed(2), yeuxVue().toFixed(1),
      map.getVerticalFieldOfView().toFixed(2), canvas.clientWidth, canvas.clientHeight,
    ].join('/');
    if (cle === derniereCamera) return;
    derniereCamera = cle;
    const i = (r.inclinaison * Math.PI) / 180;
    const cible = pointA(observateur, r.cap, VISEE * Math.cos(i));
    map.jumpTo(map.calculateCameraOptionsFromTo(
      [observateur.lng, observateur.lat], yeuxVue(),
      [cible.lng, cible.lat], yeuxVue() + VISEE * Math.sin(i)
    ));
  }

  // Champ vertical de ce qui est affiché
  function champActuel() {
    if (mode !== 'camera' || !video.videoWidth) return map.getVerticalFieldOfView();
    const L = racine.clientWidth;
    const H = racine.clientHeight;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    // champCamera vaut pour le grand côté de l'image ; l'image couvre l'écran (object-fit: cover)
    const tanGrand = Math.tan((champCamera / 2) * Math.PI / 180);
    const tanVertical = vh >= vw ? tanGrand : (tanGrand * vh) / vw;
    const echelle = Math.max(L / vw, H / vh);
    return (2 * Math.atan((tanVertical * H) / (echelle * vh)) * 180) / Math.PI;
  }

  // ---------- Étiquettes : noms inclinés à 45°, au-dessus d'une ligne commune, trait jusqu'au sommet ----------
  function remplirEtiquette(e) {
    e.el.querySelector('.pano-nom').textContent = e.sommet.nom;
    e.el.querySelector('.pano-alt').textContent = formatAltitude(e.sommet.altitude);
  }
  function etiquette(sommet) {
    let e = elements.get(sommet.cle);
    if (e) return e;
    const el = document.createElement('div');
    el.className = 'pano-sommet';
    el.dataset.cle = sommet.cle;
    el.innerHTML = '<span class="pano-nom"></span><span class="pano-alt"></span>';
    calqueEtiquettes.appendChild(el);
    const trait = document.createElementNS(SVG, 'line');
    trait.setAttribute('class', 'pano-trait');
    const point = document.createElementNS(SVG, 'circle');
    point.setAttribute('class', 'pano-point');
    point.setAttribute('r', '2.5');
    calqueReperes.append(trait, point);
    e = { el, trait, point, sommet };
    remplirEtiquette(e);
    elements.set(sommet.cle, e);
    return e;
  }

  function choisir(sommet) {
    choisi = sommet;
    fiche.hidden = !sommet;
    elements.forEach((e) => e.el.classList.toggle('choisi', e.sommet === sommet));
    if (!sommet) return;
    fiche.querySelector('strong').textContent = sommet.nom;
    fiche.querySelector('span').textContent = t('panorama.fiche', {
      altitude: formatAltitude(sommet.altitude),
      distance: formatDistance(sommet.distance),
      cap: `${t(`cardinal.${pointCardinal(sommet.cap)}`)} ${Math.round(sommet.cap) % 360}°`,
    });
  }

  // Les lignes de crête, en chemins SVG coupés hors du champ ; plus pâles au loin
  // Angle d'un point du relief vu des yeux : en 3D, plat de près (comme la carte), avec la courbure au loin (dessiné)
  const angleVu = (h, d, courbure) => angleApparent(h - observateur.altitude, d, { courbure: courbure || d > PROCHE_3D });
  function dessinerCretes(vue, courbure) {
    const demi = champHorizontal(vue.champ, vue.largeur, vue.hauteur) / 2 + 2;
    dessinerSilhouettes(vue, demi, courbure);
    for (const ligne of cretes) {
      let d = '';
      let ouvert = false;
      for (const p of ligne.points) {
        const q = Math.abs(ecartCap(p.cap, vue.cap)) <= demi
          // Depuis les vrais yeux, ceux du calcul : en 3D, la caméra est 4 à 20 m plus haut (surelevation3D) et une crête
          // proche, vue de là, tombait loin sous l'horizon (la ligne plongeait jusqu'au premier plan)
          ? projeter(p.cap, angleVu(p.h, p.d, courbure), vue)
          : null;
        if (!q) {
          ouvert = false;
          continue;
        }
        d += `${ouvert ? 'L' : 'M'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
        ouvert = true;
      }
      ligne.trace.setAttribute('d', d);
    }
  }

  function dessiner() {
    image = requestAnimationFrame(dessiner);
    if (suivreBoussole && performance.now() - derniereMesure > ABSENCE_BOUSSOLE * 4) basculerBoussole(false);
    const r = regard();
    const largeur = racine.clientWidth;
    const hauteur = racine.clientHeight;

    if (ciel) majMarges(largeur, hauteur);
    if (mode === '3d' && observateur) {
      // Les yeux restent au-dessus du relief affiché : tant que les tuiles proches arrivent, il peut être plus haut que
      // celui lu au départ, et la caméra, dessous, voyait les bords des tuiles comme des murs gris.
      // Rapprochés en douceur : un saut de hauteur ferait sauter toute la vue
      if (++imagesDessinees % 5 === 0) {
        const sol = map.queryTerrainElevation([observateur.lng, observateur.lat]);
        const yeux = Math.max(observateur.sol, Number.isFinite(sol) ? sol : -Infinity) + HAUTEUR_YEUX;
        const ecart = yeux - observateur.camera;
        if (Math.abs(ecart) > 0.2) {
          observateur.camera += Math.abs(ecart) < 1 ? ecart : ecart * 0.3;
          derniereCamera = '';
        }
      }
      placerCamera(r);
    }
    const vue = { cap: r.cap, inclinaison: r.inclinaison, champ: champActuel(), largeur, hauteur, centreY: hauteur / 2 + (marges.haut - marges.bas) / 2 };
    // Mode Caméra : l'image penche avec le téléphone, noms et crêtes la suivent (en 3D, la vue reste droite)
    const roulis = mode === 'camera' && suivreBoussole && capteur ? capteur.roulis : 0;
    const tourner = Math.abs(roulis) > 0.3 ? `rotate(${roulis.toFixed(2)}deg)` : '';
    traits.style.transform = tourner;
    calqueEtiquettes.style.transform = tourner;
    derniereVue = { vue, roulis };
    suivreCalage(vue, roulis);
    const courbure = mode === 'camera'; // la 3D de MapLibre est plate
    traits.setAttribute('viewBox', `0 0 ${largeur} ${hauteur}`);

    // Règle des caps, en bas : 4 px par degré
    const pas = 4;
    bande.style.transform = `translateX(${-(r.cap * pas) - 360 * pas + largeur / 2}px)`;
    capTexte.textContent = `${t(`cardinal.${pointCardinal(r.cap)}`)} ${Math.round(r.cap) % 360}°`;

    // Vue au sol de Soleil et Lune : crêtes calculées (vrai lever) mais pas dessinées (demande du propriétaire du
    // 24 novembre 2026)
    if (observateur && cretes.length && !ciel) dessinerCretes(vue, courbure);
    if (ciel && observateur) dessinerAstres(vue);

    // Sommets à l'écran : les plus importants gardent leur place, les voisins trop proches s'effacent
    const candidats = [];
    for (const s of sommets) {
      const p = projeter(s.cap, courbure || s.distance > PROCHE_3D ? s.angle : (Math.atan2(s.altitude - yeuxVue(), s.distance) * 180) / Math.PI, vue);
      if (!p || p.x < 4 || p.x > largeur - 4 || p.y < 0 || p.y > hauteur) continue;
      candidats.push({ s, x: p.x, y: p.y, importance: s === choisi ? Infinity : s.importance });
    }
    const gardes = choisirEtiquettes(candidats, { ecart: ECART_NOMS });
    // Ligne commune des noms : au-dessus du plus haut sommet, avec la place d'écrire en biais au-dessus
    const haut = $('.pano-entete').getBoundingClientRect().bottom;
    const base = Math.min(hauteur * 0.6, Math.max(haut + HAUTEUR_NOMS, Math.min(...gardes.map((c) => c.y)) - 26));
    const montrees = new Set();
    for (const c of gardes) {
      const e = etiquette(c.s);
      const y = Math.min(base, c.y - 14);
      montrees.add(e);
      e.el.style.transform = `translate(${c.x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(-45deg)`;
      e.el.hidden = false;
      e.trait.setAttribute('x1', c.x.toFixed(1));
      e.trait.setAttribute('x2', c.x.toFixed(1));
      e.trait.setAttribute('y1', y.toFixed(1));
      e.trait.setAttribute('y2', (c.y - 3).toFixed(1));
      e.point.setAttribute('cx', c.x.toFixed(1));
      e.point.setAttribute('cy', c.y.toFixed(1));
      e.trait.style.display = c.y - 3 > y ? '' : 'none';
      e.point.style.display = '';
    }
    elements.forEach((e) => {
      if (montrees.has(e)) return;
      e.el.hidden = true;
      e.trait.style.display = 'none';
      e.point.style.display = 'none';
    });
  }

  // ---------- Recalage automatique sur l'image (H.1, 3 décembre 2026) ----------
  // Toutes les 0,9 s, téléphone à peu près immobile, l'image de la caméra est réduite (160 px de large, telle qu'on la
  // voit à l'écran, 4 px par degré au moins) et la crête calculée y est calée (`calerHorizon`) : le décalage trouvé corrige le recalage, aux
  // deux tiers à chaque fois pour ne pas sauter. États : recherche, calé, inclinaison seule (crête trop plate pour le
  // cap), boussole seule (rien de net dans l'image), à la main (geste), arrêté. Le bouton relance ou arrête.
  let calageAuto = lire('panorama-calage-auto', true) !== false;
  const calage = { etat: 'recherche', derniere: 0, echecs: 0, capVu: null, manuel: false };
  const imageCalage = document.createElement('canvas');
  let profilCalage = null;
  function majCalage(etat) {
    calage.manuel = etat === 'main';
    const masque = !boutonCalage.hidden && !['main', 'arret', 'boussole'].includes(etat);
    if (masque !== recalageMasque) {
      recalageMasque = masque;
      majRecalage();
    }
    if (calage.etat === etat) return;
    calage.etat = etat;
    boutonCalage.dataset.etat = etat;
    poser(boutonCalage.querySelector('span'), `panorama.calage-${etat}`);
    poserAttribut(boutonCalage, 'aria-label', etat === 'arret' || etat === 'main' ? 'panorama.calage-relancer' : 'panorama.calage-arreter');
  }
  majCalage(calageAuto ? 'recherche' : 'arret');
  boutonCalage.addEventListener('click', () => {
    calageAuto = calage.etat === 'arret' || calage.etat === 'main';
    ecrire('panorama-calage-auto', calageAuto);
    calage.echecs = 0;
    calage.derniere = 0;
    majCalage(calageAuto ? 'recherche' : 'arret');
  });
  function suivreCalage(vue, roulis) {
    const possible = mode === 'camera' && suivreBoussole && Boolean(capteur) && !ciel;
    if (boutonCalage.hidden === possible) {
      boutonCalage.hidden = !possible;
      majCalage(calage.etat === 'main' ? 'main' : calageAuto ? 'recherche' : 'arret');
    }
    if (!possible || !calageAuto || calage.manuel || pointeurs.size) return;
    const maintenant = performance.now();
    if (maintenant - calage.derniere < 900) return;
    const ligne = cretes.find((l) => l.horizon);
    if (!ligne || !observateur || !video.videoWidth || video.readyState < 2) return;
    calage.derniere = maintenant;
    // Téléphone qui tourne : l'image et la boussole ne sont pas du même instant, on attend qu'il se pose
    const bouge = calage.capVu !== null && Math.abs(ecartCap(capteur.cap, calage.capVu)) > 2;
    calage.capVu = capteur.cap;
    if (bouge) return;
    if (profilCalage?.ligne !== ligne) profilCalage = { ligne, profil: profilHorizon(ligne.points, observateur) };
    // Au moins 4 px par degré, sinon une crête décalée de quelques degrés ressemble à la vraie (écran large)
    const L = Math.round(Math.min(320, Math.max(160, champHorizontal(vue.champ, vue.largeur, vue.hauteur) * 4)));
    const H = Math.max(40, Math.round((L * vue.hauteur) / vue.largeur));
    if (imageCalage.width !== L || imageCalage.height !== H) {
      imageCalage.width = L;
      imageCalage.height = H;
    }
    const g = imageCalage.getContext('2d', { willReadFrequently: true });
    const { sx, sy, sl, sh } = partieVisible(video.videoWidth, video.videoHeight, vue.largeur, vue.hauteur);
    let pixels;
    try {
      g.drawImage(video, sx, sy, sl, sh, 0, 0, L, H);
      pixels = g.getImageData(0, 0, L, H).data;
    } catch {
      return;
    }
    const k = L / vue.largeur;
    const r = calerHorizon(carteBords(pixels, L, H), L, H, profilCalage.profil, {
      cap: vue.cap, inclinaison: vue.inclinaison, champ: vue.champ, largeur: L, hauteur: H, centreY: vue.centreY * k,
    }, { roulis });
    calage.resultat = r;
    if (!r?.fiable) {
      calage.echecs += 1;
      if (calage.echecs >= 3) majCalage('boussole');
      return;
    }
    calage.echecs = 0;
    const dCap = r.capFiable ? r.cap : 0;
    recalage = {
      cap: ecartCap(recalage.cap + dCap * 0.7, 0),
      inclinaison: borner(recalage.inclinaison + r.inclinaison * 0.7, -30, 30),
    };
    majRecalage();
    const pose = Math.abs(dCap) < 0.6 && Math.abs(r.inclinaison) < 0.6;
    majCalage(!pose ? 'recherche' : r.capFiable ? 'cale' : 'inclinaison');
  }

  // Captures : une caméra simulée filme la crête au vrai cap, la boussole simulée se trompe ; le calage doit le voir
  if (import.meta.env.DEV) {
    window.horizonMontis = {
      etat: () => {
        const ligne = cretes.find((l) => l.horizon);
        return {
          capteur, recalage, calage: calage.etat, resultat: calage.resultat, champ: champActuel(), largeur: racine.clientWidth, hauteur: racine.clientHeight,
          profil: ligne && observateur ? profilHorizon(ligne.points, observateur) : null,
        };
      },
    };
  }

  // ---------- Capture de diagnostic (9 décembre 2026, essais sur le terrain) ----------
  // L'image brute de la caméra (telle qu'à l'écran, sans les traits) et, dessous, en clair, tout ce qui a servi à
  // poser la crête : position, capteurs, recalage, champ, sommets (avec leur place dans l'image), crête calculée
  // degré par degré. Une seule image JPEG, lisible même recompressée par une messagerie, pour rejouer le calage.
  function capturerDiagnostic() {
    if (!video.videoWidth || !derniereVue) return;
    const { vue, roulis } = derniereVue;
    const { sx, sy, sl, sh } = partieVisible(video.videoWidth, video.videoHeight, vue.largeur, vue.hauteur);
    const k = sl / vue.largeur; // px de l'image par px de l'écran
    const f2 = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : '—');
    const f1 = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : '—');
    const lieu = observateur ? depart?.lieux?.[observateur.source] : null;
    const lignes = [
      `MONTIS HORIZON DIAGNOSTIC · v${__VERSION_MONTIS__} · ${new Date().toISOString()}`,
      `POSITION ${observateur ? `${observateur.lat.toFixed(6)}, ${observateur.lng.toFixed(6)}` : '—'} · source ${observateur?.source ?? '—'} · precision ${f1(lieu?.precision)} m`,
      `ALTITUDE sol ${f1(observateur?.sol)} m · yeux ${f1(observateur?.altitude)} m`,
      `CAP affiche ${f2(vue.cap)} · capteur ${f2(capteur?.cap)} (declinaison ${f2(declinaison)} incluse) · recalage ${f2(recalage.cap)}`,
      `INCLINAISON affichee ${f2(vue.inclinaison)} · capteur ${f2(capteur?.inclinaison)} · recalage ${f2(recalage.inclinaison)} · roulis ${f2(roulis)}`,
      `CHAMP camera ${f1(champCamera)} (grand cote) · vertical ecran ${f2(vue.champ)} · horizontal ${f2(champHorizontal(vue.champ, vue.largeur, vue.hauteur))}`,
      `IMAGE video ${video.videoWidth}x${video.videoHeight} · partie ${Math.round(sx)},${Math.round(sy)} ${Math.round(sl)}x${Math.round(sh)} · ecran ${vue.largeur}x${vue.hauteur} · centreY ${f1(vue.centreY)} · dpr ${f2(devicePixelRatio)}`,
      `CALAGE ${calageAuto ? 'auto' : 'arrete'} · etat ${calage.etat} · echecs ${calage.echecs} · ${calage.resultat ? JSON.stringify(calage.resultat) : 'aucun resultat'}`,
      `APPAREIL ${navigator.userAgent.replace(/^Mozilla\/5\.0 /, '')}`,
    ];
    // Sommets visibles, avec leur place dans l'image (avant le roulis)
    const places = sommets
      .map((s) => ({ s, p: projeter(s.cap, s.angle, vue) }))
      .filter(({ p }) => p && p.x >= 0 && p.x <= vue.largeur && p.y >= 0 && p.y <= vue.hauteur)
      .sort((a, b) => b.s.importance - a.s.importance)
      .slice(0, 14);
    lignes.push(`SOMMETS (${places.length}) : nom, altitude, cap, distance km, angle, x y dans l'image`);
    for (const { s, p } of places) {
      lignes.push(`  ${s.nom} · ${Math.round(s.altitude)} m · ${f2(s.cap)} · ${f2(s.distance / 1000)} km · ${f2(s.angle)} · ${Math.round(p.x * k)} ${Math.round(p.y * k)}`);
    }
    // Crête de l'horizon (angle au-dessus de l'horizontale), degré par degré sur le champ et un peu au-delà
    const ligne = cretes.find((l) => l.horizon);
    if (ligne && observateur) {
      const profil = profilHorizon(ligne.points, observateur);
      const demi = Math.ceil(champHorizontal(vue.champ, vue.largeur, vue.hauteur) / 2) + 8;
      const depuis = Math.round(vue.cap) - demi;
      const angles = [];
      for (let c = depuis; c <= depuis + 2 * demi; c += 1) angles.push(f2(profil(((c % 360) + 360) % 360)));
      lignes.push(`CRETE depuis le cap ${((depuis % 360) + 360) % 360}, un degre par valeur :`);
      for (let i = 0; i < angles.length; i += 12) lignes.push(`  ${angles.slice(i, i + 12).join(' ')}`);
    } else lignes.push('CRETE non calculee');

    // Mise en page : texte à 1/42 de la largeur, coupé aux espaces
    const L = Math.round(sl);
    const H = Math.round(sh);
    const taille = Math.max(16, Math.round(L / 42));
    const toile = document.createElement('canvas');
    const g = toile.getContext('2d');
    g.font = `${taille}px monospace`;
    const coupees = [];
    for (const l of lignes) {
      let reste = l;
      while (g.measureText(reste).width > L - 2 * taille) {
        let n = reste.length;
        while (n > 1 && g.measureText(reste.slice(0, n)).width > L - 2 * taille) n -= 1;
        const espace = reste.lastIndexOf(' ', n);
        const coupe = espace > n * 0.5 ? espace : n;
        coupees.push(reste.slice(0, coupe));
        reste = `    ${reste.slice(coupe).trimStart()}`;
      }
      coupees.push(reste);
    }
    const interligne = Math.round(taille * 1.3);
    toile.width = L;
    toile.height = H + interligne * (coupees.length + 1);
    g.drawImage(video, sx, sy, sl, sh, 0, 0, L, H);
    g.fillStyle = '#000';
    g.fillRect(0, H, L, toile.height - H);
    g.fillStyle = '#fff';
    g.font = `${taille}px monospace`;
    g.textBaseline = 'top';
    coupees.forEach((l, i) => g.fillText(l, taille, H + interligne * (i + 0.5)));
    toile.toBlob((blob) => {
      if (!blob) return;
      const lien = document.createElement('a');
      lien.href = URL.createObjectURL(blob);
      const d = new Date();
      const deux = (n) => String(n).padStart(2, '0');
      lien.download = `montis-horizon-${d.getFullYear()}${deux(d.getMonth() + 1)}${deux(d.getDate())}-${deux(d.getHours())}${deux(d.getMinutes())}${deux(d.getSeconds())}.jpg`;
      document.body.appendChild(lien);
      lien.click();
      lien.remove();
      setTimeout(() => URL.revokeObjectURL(lien.href), 10000);
      afficherEtat('panorama.diagnostic-fait', null, 3000);
    }, 'image/jpeg', 0.92);
  }

  // ---------- Caméra ----------
  async function changerMode(nouveau) {
    if (nouveau === mode) return;
    if (nouveau === 'camera') {
      if (!navigator.mediaDevices?.getUserMedia) {
        afficherEtat('panorama.camera-absente');
        return;
      }
      try {
        // Pleine HD au moins : sans taille demandée, Chrome donne du 640 × 480, agrandi et flou sur un grand écran
        // (retour du propriétaire du 2 décembre 2026, Galaxy S26 Ultra)
        flux = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
          audio: false,
        });
        regleCamera(flux.getVideoTracks()[0]);
      } catch (err) {
        console.warn('Caméra indisponible :', err);
        afficherEtat(err?.name === 'NotAllowedError' ? 'panorama.camera-refusee' : 'panorama.camera-absente');
        return;
      }
      if (!ouvert) return arreterFlux();
      video.srcObject = flux;
      video.hidden = false;
      await video.play().catch(() => {});
      document.body.classList.add('panorama-camera');
      boutonDiagnostic.hidden = false;
    } else {
      boutonDiagnostic.hidden = true;
      arreterFlux();
      video.hidden = true;
      document.body.classList.remove('panorama-camera');
      derniereCamera = '';
    }
    mode = nouveau;
    racine.querySelectorAll('.pano-modes button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
  }
  // Mise au point et exposition continues quand le téléphone les propose (sinon certains restent sur une mise au
  // point fixe, près de l'objectif : paysage flou)
  function regleCamera(piste) {
    const possible = piste?.getCapabilities?.() ?? {};
    const avance = {};
    if (possible.focusMode?.includes('continuous')) avance.focusMode = 'continuous';
    if (possible.exposureMode?.includes('continuous')) avance.exposureMode = 'continuous';
    if (possible.whiteBalanceMode?.includes('continuous')) avance.whiteBalanceMode = 'continuous';
    if (Object.keys(avance).length) piste.applyConstraints({ advanced: [avance] }).catch(() => {});
  }
  function arreterFlux() {
    flux?.getTracks().forEach((piste) => piste.stop());
    flux = null;
    video.srcObject = null;
  }

  // ---------- Calculs, par petits morceaux pour ne pas figer l'écran ----------
  // Par tranches de 12 ms, puis la main au navigateur : pas d'image par tranche (requestAnimationFrame), sinon un
  // affichage lent (téléphone modeste, double résolution) ralentissait d'autant le calcul (crêtes en plus d'une minute)
  const TRANCHE = 12;
  let debutTranche = performance.now();
  const pause = async () => {
    if (performance.now() - debutTranche < TRANCHE) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
    debutTranche = performance.now();
  };

  async function calculerSommets(liste, signal) {
    const visibles = [];
    for (let i = 0; i < liste.length; i += 1) {
      const s = liste[i];
      if (!Number.isFinite(s.altitude)) continue;
      const v = estVisible(observateur, s, relief);
      if (v.visible && v.distance > 50) {
        const r = { ...s, ...v, cle: `${s.nom}/${s.lng.toFixed(4)}/${s.lat.toFixed(4)}` };
        r.importance = importanceSommet(r);
        visibles.push(r);
      }
      await pause();
      if (signal.aborted) return;
      if (i % 20 === 19) sommets = visibles.slice();
    }
    sommets = visibles;
  }

  // Lignes de crête : un rayon tous les PAS_CRETES degrés, puis les crêtes voisines reliées
  let silhouettes = [];
  const angleProche = [];
  async function calculerCretes(signal) {
    const colonnes = [];
    for (let cap = 0; cap < 360; cap += PAS_CRETES) {
      const trouvees = cretesCap(observateur, cap, relief, { distanceMax: DISTANCE_MAX })
        .filter((c) => c.horizon || c.d >= 300); // l'horizon toujours : il donne le vrai lever des astres
      colonnes.push({ cap, cretes: trouvees });
      // Haut du relief que montre la carte 3D dans ce cap : le bas des silhouettes lointaines
      angleProche[Math.round(cap / PAS_CRETES)] = angleMaxRelief(observateur, cap, PROCHE_3D, relief, { courbure: false });
      await pause();
      if (signal.aborted) return;
    }
    // Le nord fermé : la première colonne revient à la fin
    colonnes.push({ ...colonnes[0], cap: 360 });
    calqueCretes.replaceChildren();
    cretes = relierCretes(colonnes).map((ligne) => {
      const trace = document.createElementNS(SVG, 'path');
      const moyenne = ligne.points.reduce((t, p) => t + p.d, 0) / ligne.points.length;
      trace.setAttribute('class', `pano-crete ${ligne.horizon ? 'horizon' : moyenne < 5000 ? 'proche' : moyenne < 25000 ? 'moyenne' : 'loin'}`);
      calqueCretes.appendChild(trace);
      return { ...ligne, trace, moyenne };
    });
    // Silhouettes des crêtes lointaines, de la plus loin à la plus proche (la plus proche couvre le bas des autres)
    calqueSilhouettes.replaceChildren();
    silhouettes = cretes
      .filter((l) => l.moyenne > PROCHE_3D && l.points.length > 1)
      .sort((a, b) => b.moyenne - a.moyenne)
      .map((ligne) => {
        const forme = document.createElementNS(SVG, 'path');
        forme.setAttribute('class', 'pano-silhouette');
        forme.style.fill = couleurLointain(ligne.moyenne);
        calqueSilhouettes.appendChild(forme);
        return { ligne, forme };
      });
  }

  // Plus c'est loin, plus c'est pâle et bleuté (perspective aérienne) ; gris bleu doux vers 12 km, presque ciel au loin
  function couleurLointain(distance) {
    const f = Math.max(0, Math.min(1, (distance - PROCHE_3D) / (180000 - PROCHE_3D))) ** 0.7;
    const melange = (a, b) => Math.round(a + (b - a) * f);
    return `rgb(${melange(128, 205)}, ${melange(142, 217)}, ${melange(166, 234)})`;
  }

  // En 3D seulement : chaque crête lointaine pleine, de son sommet jusqu'à l'horizon de la carte proche
  function dessinerSilhouettes(vue, demi, courbure) {
    calqueSilhouettes.style.display = courbure ? 'none' : '';
    if (courbure) return;
    // Le ciel peint derrière la carte : son horizon suit le regard
    const horizon = projeter(vue.cap, 0, vue);
    if (horizon) lointain.style.setProperty('--pano-horizon', `${Math.round(horizon.y)}px`);
    const proche = (cap) => {
      const a = angleProche[Math.round((((cap % 360) + 360) % 360) / PAS_CRETES) % angleProche.length];
      return Number.isFinite(a) ? a : -2;
    };
    for (const { ligne, forme } of silhouettes) {
      let d = '';
      let haut = [];
      const fermer = () => {
        if (haut.length > 1) {
          const bas = haut.map(({ cap }) => projeter(cap, proche(cap), vue)).filter(Boolean).reverse();
          d += `M${haut.map(({ q }) => `${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join('L')}L${bas.map((q) => `${q.x.toFixed(1)} ${Math.max(q.y, 0).toFixed(1)}`).join('L')}Z`;
        }
        haut = [];
      };
      for (const p of ligne.points) {
        const q = Math.abs(ecartCap(p.cap, vue.cap)) <= demi ? projeter(p.cap, angleVu(p.h, p.d, false), vue) : null;
        if (!q) {
          fermer();
          continue;
        }
        haut.push({ cap: p.cap, q });
      }
      fermer();
      forme.setAttribute('d', d);
    }
  }

  // Vue du ciel sur téléphone : le panneau de la frise couvre le bas de l'écran. La perspective se centre sur la bande
  // visible au-dessus (marges de MapLibre), sinon l'horizon et les astres bas passaient dessous
  let marges = { haut: 0, bas: 0 };
  function majMarges(largeur, hauteur) {
    const haut = Math.round($('.pano-entete').getBoundingClientRect().bottom);
    let bas = Math.round(hauteur - $('.pano-pied').getBoundingClientRect().top);
    const p = document.getElementById('outil-rapide-panneau-ciel');
    const boite = p && !p.hidden ? p.getBoundingClientRect() : null;
    // Un panneau sur toute la largeur (téléphone) ; sur ordinateur, il est sur le côté
    if (boite?.height && boite.width > largeur * 0.6) bas = Math.max(bas, Math.round(hauteur - boite.top));
    if (haut === marges.haut && bas === marges.bas) return;
    marges = { haut, bas };
    map.setPadding({ top: haut, bottom: bas, left: 0, right: 0 });
    derniereCamera = '';
  }

  // ---------- Soleil et Lune (vue du ciel) ----------
  // Trajectoires du jour de la frise : déjà parcourue en trait plein, à venir en pointillés, cachées derrière le
  // relief ; une marque à chaque heure ; vrai lever et vrai coucher (passage de la crête) marqués
  let desabonnerCiel = null;
  let trajets = null; // { cle, soleil, lune }
  let horizonDe = null; // cap → angle du relief, d'après la ligne d'horizon
  let levers = { soleil: null, lune: null };
  let passagesLevers = {}; // début du passage dont les levers sont calculés, par astre
  const ASTRES = ['soleil', 'lune'];
  const traces = {};
  for (const astre of ASTRES) {
    const groupe = document.createElementNS(SVG, 'g');
    groupe.setAttribute('class', `pano-astre pano-astre-${astre}`);
    groupe.innerHTML = '<path class="passe"/><path class="futur"/><g class="heures"></g><g class="reels"></g>';
    calqueAstres.appendChild(groupe);
    traces[astre] = {
      passe: groupe.querySelector('.passe'),
      futur: groupe.querySelector('.futur'),
      heures: groupe.querySelector('.heures'),
      reels: groupe.querySelector('.reels'),
    };
  }

  function majTrajets() {
    const d = ciel.trajets();
    if (trajets && d.cle === trajets.cle) return;
    trajets = { cle: d.cle, soleil: trajetAstre(d.soleil, d.debut, d.fin), lune: trajetAstre(d.lune, d.debut, d.fin) };
    majLevers();
  }

  function majLevers() {
    const ligne = cretes.find((l) => l.horizon);
    if (!ligne || !observateur || !trajets) return;
    horizonDe = profilHorizon(ligne.points, observateur);
    const t = ciel.instant();
    levers = Object.fromEntries(ASTRES.map((a) => {
      const passage = passageAstre(trajets[a], t, horizonDe);
      if (!passage) return [a, { lever: null, coucher: null }];
      // Un point de part et d'autre, pour trouver le passage de la crête
      return [a, leverCoucherReels(trajets[a].slice(Math.max(0, passage[0] - 1), passage[1] + 2), horizonDe)];
    }));
    passagesLevers = Object.fromEntries(ASTRES.map((a) => [a, passageAstre(trajets[a], t, horizonDe)?.[0] ?? null]));
    ciel.surLevers(levers);
  }

  // Position d'un astre à l'instant t, d'après sa trajectoire (points toutes les 5 min)
  function astreA(trajet, t) {
    if (!trajet.length) return null;
    const i = trajet.findIndex((p) => p.t >= t);
    // Avant le début : le premier point ; après la fin : le dernier (il rendait le premier)
    if (i === 0) return trajet[0];
    if (i < 0) return trajet[trajet.length - 1];
    const a = trajet[i - 1];
    const b = trajet[i];
    const f = (t - a.t) / (b.t - a.t);
    return { t, azimut: a.azimut + ecartCap(b.azimut, a.azimut) * f, hauteur: a.hauteur + (b.hauteur - a.hauteur) * f };
  }

  // En arrivant : tourné vers le soleil, ou vers la Lune la nuit, assez haut pour voir sa course et l'horizon
  function regarderAstre() {
    const t = ciel.instant();
    majTrajets();
    const choix = ASTRES.map((a) => astreA(trajets[a], t)).find((p) => p && p.hauteur > 0) ?? astreA(trajets.soleil, t);
    libre = { cap: choix.azimut, inclinaison: borner(choix.hauteur * 0.6, 0, 30) };
  }

  let vueAstres = null;
  function regarderVers(astre) {
    if (!trajets) return;
    const p = astreA(trajets[astre], ciel.instant());
    if (!p) return;
    if (suivreBoussole) basculerBoussole(false);
    libre = { cap: p.azimut, inclinaison: borner(p.hauteur, INCLINAISON_MIN, inclinaisonMax) };
  }
  // Astre sous le doigt : à moins de 44 px de sa position à l'écran
  function astreTouche(x, y) {
    if (!ciel || !trajets) return null;
    for (const [astre, selecteur] of [['soleil', '.soleil-ciel'], ['lune', '.lune-ciel']]) {
      const element = document.querySelector(`${selecteur}:not([hidden])`);
      if (!element) continue;
      const r = element.getBoundingClientRect();
      if (Math.hypot(r.left - x, r.top - y) < 48) return astre;
    }
    if (!vueAstres) return null;
    const boite = racine.getBoundingClientRect();
    for (const astre of ASTRES) {
      const p = astreA(trajets[astre], ciel.instant());
      const q = p && projeter(p.azimut, p.hauteur, vueAstres);
      if (q && Math.hypot(q.x - (x - boite.left), q.y - (y - boite.top)) < 44) return astre;
    }
    return null;
  }

  function dessinerAstres(vue) {
    if (!trajets) return;
    const t = ciel.instant();
    vueAstres = vue;
    const marge = Math.max(vue.largeur, vue.hauteur);
    const dansEcran = (q) => q && q.x > -marge && q.x < vue.largeur + marge && q.y > -marge && q.y < vue.hauteur + marge;
    const place = (p) => {
      const q = projeter(p.azimut, p.hauteur, vue);
      return dansEcran(q) ? q : null;
    };
    const visible = (p) => p.hauteur > (horizonDe ? horizonDe(p.azimut) : 0) && Boolean(place(p));
    const passages = Object.fromEntries(ASTRES.map((a) => [a, passageAstre(trajets[a], t, horizonDe ?? undefined)]));
    // Le passage a changé (on a fait défiler la frise) : ses vrais lever et coucher aussi
    if (horizonDe && ASTRES.some((a) => (passages[a]?.[0] ?? null) !== (passagesLevers[a] ?? null))) majLevers();
    for (const astre of ASTRES) {
      const passage = passages[astre];
      // Un point de part et d'autre du passage : la trajectoire touche l'horizon
      const trajet = passage ? trajets[astre].slice(Math.max(0, passage[0] - 1), passage[1] + 2) : [];
      const tr = traces[astre];
      let passe = '';
      let futur = '';
      let suite = { passe: false, futur: false };
      let heures = '';
      trajet.forEach((p, i) => {
        const q = visible(p) ? place(p) : null;
        const cote = p.t <= t ? 'passe' : 'futur';
        const autre = cote === 'passe' ? 'futur' : 'passe';
        if (!q) {
          suite = { passe: false, futur: false };
          return;
        }
        const point = `${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
        if (cote === 'passe') passe += `${suite.passe ? 'L' : 'M'}${point}`;
        else futur += `${suite.futur ? 'L' : 'M'}${point}`;
        suite[cote] = true;
        suite[autre] = false;
        // Une marque par heure (les points partent de minuit, toutes les 5 min)
        if (i % 12 === 0 && i > 0 && i < trajet.length - 1) {
          heures += `<circle cx="${q.x.toFixed(1)}" cy="${q.y.toFixed(1)}" r="2.2"/><text x="${(q.x + 6).toFixed(1)}" y="${(q.y - 6).toFixed(1)}">${ciel.heure(p.t).replace(/h00$/, 'h')}</text>`;
        }
      });
      // Le trait plein rejoint les pointillés à l'instant de la frise
      const maintenant = astreA(trajet, t);
      if (maintenant && visible(maintenant)) {
        const q = place(maintenant);
        if (q && passe) passe += `L${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
      }
      tr.passe.setAttribute('d', passe);
      tr.futur.setAttribute('d', futur);
      tr.heures.innerHTML = heures;
      // Vrai lever et vrai coucher, sur la crête
      let reels = '';
      for (const cle of ['lever', 'coucher']) {
        const instantReel = levers[astre]?.[cle];
        if (!instantReel) continue;
        const p = astreA(trajet, instantReel);
        if (!p) continue;
        const q = place(p);
        if (!q) continue;
        reels += `<circle class="reel" cx="${q.x.toFixed(1)}" cy="${q.y.toFixed(1)}" r="4.5"/><text class="reel" x="${(q.x + 8).toFixed(1)}" y="${(q.y + 14).toFixed(1)}">${ciel.heure(instantReel)}</text>`;
      }
      tr.reels.innerHTML = reels;
    }
  }

  // ---------- Position ----------
  // Position du navigateur, avec sa précision et son âge (choisirDepart écarte les vieilles et les approximatives)
  function position() {
    return new Promise((resolve) => {
      if (!('geolocation' in navigator)) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        ({ coords, timestamp }) => resolve({ lng: coords.longitude, lat: coords.latitude, precision: coords.accuracy, instant: timestamp }),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }
      );
    });
  }

  // Charge tout depuis un lieu : relief, sommets visibles, crêtes. Un nouveau lieu interrompt le précédent.
  async function charger(source) {
    chargement?.abort();
    const controle = new AbortController();
    chargement = controle;
    const { signal } = controle;
    const lieu = depart.lieux[source];
    echec = null;
    sommets = [];
    cretes = [];
    silhouettes = [];
    calqueCretes.replaceChildren();
    calqueSilhouettes.replaceChildren();
    choisir(null);
    elements.forEach((e) => {
      e.el.remove();
      e.trait.remove();
      e.point.remove();
    });
    elements.clear();
    afficherEtat(ciel ? 'panorama.chargement-relief' : 'panorama.chargement');
    let altitude;
    try {
      altitude = await altitudeRelief(lieu.lng, lieu.lat, 13);
    } catch (err) {
      if (signal.aborted) return;
      console.warn('Relief indisponible :', err);
      echec = source;
      observateur = null;
      majLieu();
      afficherEtat('panorama.erreur-relief', { message: messageErreur(err) });
      return;
    }
    if (signal.aborted) return;
    observateur = { lng: lieu.lng, lat: lieu.lat, sol: altitude, altitude: altitude + HAUTEUR_YEUX, camera: altitude + HAUTEUR_YEUX, source };
    declinaison = declinaisonMagnetique(lieu.lat, lieu.lng);
    derniereCamera = '';
    majLieu();
    // Voile tant que le relief proche n'est pas chargé : avant, les bords des tuiles se voient comme des murs gris
    racine.classList.add('pano-attente');
    const leverVoile = () => racine.classList.remove('pano-attente');
    requestAnimationFrame(() => requestAnimationFrame(() => map.once('idle', leverVoile)));
    setTimeout(leverVoile, 10000);
    try {
      const modele = map.getSource('osm-vecteur')?.tiles?.[0];
      // Sommets en échec (serveur des tuiles qui ne répond pas) : le relief et ses crêtes restent, le message le dit
      // (avant, tout Horizon abandonnait, ligne de crête comprise)
      const [donnees, lecteurRelief] = await Promise.all([
        ciel ? { sommets: [], incomplet: false } : chargerSommets(observateur, modele, signal).catch((erreur) => {
          if (erreur?.name === 'AbortError' || signal.aborted) throw erreur;
          console.warn('Sommets indisponibles :', erreur);
          return { sommets: [], incomplet: false, erreur };
        }),
        chargerRelief(observateur),
      ]);
      if (signal.aborted) return;
      relief = lecteurRelief;
      // Les yeux au-dessus du relief même qu'on va lire autour (plus lissé que celui du point, au zoom 13) : au fond
      // d'une vallée, ce relief lissé passait au-dessus des yeux à quelques dizaines de mètres, faux mur qui cachait
      // l'horizon dans certains caps et pas dans les voisins
      const solLu = relief(observateur.lng, observateur.lat, 0);
      if (Number.isFinite(solLu) && solLu > observateur.sol) {
        observateur.altitude = solLu + HAUTEUR_YEUX;
        observateur.camera = Math.max(observateur.camera, observateur.altitude);
      }
      // Relief tout proche, pour la hauteur de la caméra 3D : 16 caps à 30, 60 et 120 m
      const autour = [];
      for (let i = 0; i < 16; i += 1) {
        for (const d of [30, 60, 120]) {
          const p = pointA(observateur, i * 22.5, d);
          autour.push(relief(p.lng, p.lat, d));
        }
      }
      observateur.surelevation = surelevation3D(observateur.sol, autour);
      derniereCamera = '';
      await calculerSommets(donnees.sommets, signal);
      if (signal.aborted) return;
      const finCretes = calculerCretes(signal);
      if (ciel) {
        afficherEtat(capteur ? null : 'panorama.sans-boussole', null, 6000);
        await finCretes;
        if (!signal.aborted) majLevers();
        return;
      }
      if (donnees.erreur) {
        echec = source; // relancé au retour du réseau
        afficherEtat('panorama.erreur', { message: messageErreur(donnees.erreur) });
      } else if (!sommets.length) afficherEtat('panorama.aucun');
      else if (donnees.incomplet) afficherEtat('panorama.incomplet', null, 6000);
      else if (source === 'centre' && depart.autre === 'gps') afficherEtat('panorama.depuis-centre', null, 7000);
      else if (source === 'centre') afficherEtat('panorama.sans-gps', null, 6000);
      else if (!capteur) afficherEtat('panorama.sans-boussole', null, 6000);
      else afficherEtat(null);
    } catch (err) {
      if (err?.name === 'AbortError' || signal.aborted) return;
      console.warn('Relief indisponible :', err);
      echec = source;
      afficherEtat('panorama.erreur-relief', { message: messageErreur(err) });
    }
  }

  // Ta position ⇄ centre de la carte
  function changerLieu() {
    if (!depart?.autre) return;
    const actuelle = observateur?.source ?? depart.source;
    charger(actuelle === depart.autre ? depart.source : depart.autre);
  }

  // ---------- Entrée et sortie ----------
  // Textes de la carte, et bâtiments 3D : à hauteur d'homme en ville, ils bouchaient toute la vue sur le relief
  // (3 décembre 2026)
  function cacherTextes() {
    for (const couche of map.getStyle().layers) {
      const cacher = couche.type === 'symbol' || COUCHES_BATIMENTS.includes(couche.id);
      if (!cacher || couche.layout?.visibility === 'none') continue;
      textesCaches.add(couche.id);
      map.setLayoutProperty(couche.id, 'visibility', 'none');
    }
  }
  // D'autres modules remettent leurs couches visibles : on les recache
  let attenteStyle = 0;
  const surStyle = () => {
    cancelAnimationFrame(attenteStyle);
    attenteStyle = requestAnimationFrame(cacherTextes);
  };

  async function demarrer() {
    document.body.appendChild(racine);
    document.body.classList.add('panorama-actif');
    if (ciel) {
      document.body.classList.add('panorama-ciel');
      desabonnerCiel = ciel.abonner(() => majTrajets());
      majTrajets();
    }
    etat.panorama = true;
    majLieu();
    bloquerFiches(true);
    ['dragPan', 'dragRotate', 'scrollZoom', 'touchZoomRotate', 'touchPitch', 'doubleClickZoom', 'keyboard', 'boxZoom']
      .forEach((g) => map[g]?.disable());

    racine.addEventListener('pointerdown', surPointeur);
    racine.addEventListener('pointermove', surPointeur);
    racine.addEventListener('pointerup', surPointeur);
    racine.addEventListener('pointercancel', surPointeur);
    racine.addEventListener('wheel', surMolette, { passive: false });
    $('.pano-fermer').addEventListener('click', fermer);
    $('.pano-choisir').addEventListener('click', () => {
      // Vue au sol de Soleil et Lune : c'est elle qui se relance, au point touché ; sinon Horizon lui-même
      const relancer = ciel
        ? (lieu) => window.dispatchEvent(new CustomEvent('montis:ciel-au-sol', { detail: lieu }))
        : (lieu) => ouvrirPanorama(map, { point: lieu, boussole: permissionBoussole, retour });
      fermer({ sansRetour: !ciel });
      demanderLieu(map, relancer);
    });
    racine.querySelectorAll('.pano-modes button').forEach((b) => b.addEventListener('click', () => changerMode(b.dataset.mode)));
    boutonBoussole.addEventListener('click', () => basculerBoussole(!suivreBoussole));
    $('.pano-fiche-fermer').addEventListener('click', () => choisir(null));
    boutonRecalage.addEventListener('click', () => {
      recalage = { cap: 0, inclinaison: 0 };
      majRecalage();
      if (calage.etat === 'main') majCalage(calageAuto ? 'recherche' : 'arret');
    });
    window.addEventListener('keydown', surTouche);

    // Boussole : demandée à iOS par l'appui (menu.js) ; on écoute quelle que soit la réponse (Chrome répond
    // aussi « refusé » quand il n'a pas de capteur) : sans mesure, regard libre au doigt
    Promise.resolve(permissionBoussole).then(() => {
      if (ouvert) window.addEventListener(evenementOrientation, surOrientation);
    });
    lieuTexte.addEventListener('click', changerLieu);

    // Carte : 3D, relief à sa vraie hauteur, caméra libre au-dessus du sol, textes de la carte cachés
    const centre = map.getCenter();
    if (!etat.mode3D) etat.basculerMode();
    etat.exageration = 1;
    etat.majTerrain?.();
    map.getContainer().insertBefore(lointain, map.getCanvasContainer());
    etat.cielImpose = CIEL_TRANSPARENT;
    etat.majCiel?.(true);
    map.setMaxPitch(90 + inclinaisonMax);
    map.setCenterClampedToGround(false);
    // Perspective centrée sur l'écran (une visite ou un panneau a pu poser une marge) ; la vue du ciel pose la sienne
    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    const champ =Math.min(CHAMP_3D_MAX, (2 * Math.atan(Math.tan((CHAMP_3D_HORIZONTAL / 2) * Math.PI / 180) * racine.clientHeight / racine.clientWidth)) * 180 / Math.PI);
    champ3d = Math.max(avant.champ, champ);
    map.setVerticalFieldOfView(champ3d);
    cacherTextes();
    map.on('styledata', surStyle);
    racine.classList.add('pano-attente');
    image = requestAnimationFrame(dessiner);

    // D'où regarder : le point de la fiche, sinon la position si la carte montre ses alentours, sinon le centre
    if (!point) afficherEtat('panorama.recherche-position');
    const gps = point ? null : await position();
    if (!ouvert) return;
    const lieux = { centre: { lng: centre.lng, lat: centre.lat }, gps, point };
    depart = { ...choisirDepart(lieux), lieux };
    if (ciel) regarderAstre();
    charger(depart.source);
  }

  function surTouche(e) {
    if (e.key === 'Escape') fermer();
  }

  function fermer(options) {
    if (ouvert === null) return;
    ouvert = null;
    chargement?.abort();
    cancelAnimationFrame(image);
    cancelAnimationFrame(attenteStyle);
    arretLangue?.();
    arretReseau();
    desabonnerCiel?.();
    window.removeEventListener(evenementOrientation, surOrientation);
    window.removeEventListener('keydown', surTouche);
    if (suiviPosition !== null) navigator.geolocation.clearWatch(suiviPosition);
    arreterFlux();
    map.off('styledata', surStyle);
    textesCaches.forEach((id) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', 'visible'));
    textesCaches.clear();

    lointain.remove();
    etat.cielImpose = avant.ciel;
    etat.majCiel?.(true);
    map.setVerticalFieldOfView(avant.champ);
    map.setCenterClampedToGround(avant.centreAuSol);
    map.setPadding(avant.marges);
    etat.exageration = avant.exageration;
    map.setMaxPitch(85);
    etat.panorama = false;
    map.jumpTo(avant.camera);
    if (!avant.mode3D && etat.mode3D) etat.basculerMode();
    else etat.majTerrain?.();
    ['dragPan', 'dragRotate', 'scrollZoom', 'touchZoomRotate', 'doubleClickZoom', 'keyboard', 'boxZoom']
      .forEach((g) => map[g]?.enable());
    if (etat.mode3D) map.touchPitch.enable();
    bloquerFiches(false);
    document.body.classList.remove('panorama-actif', 'panorama-camera', 'panorama-ciel');
    racine.remove();
    if (!options?.sansRetour) retour?.();
  }

  return { demarrer, fermer };
}
