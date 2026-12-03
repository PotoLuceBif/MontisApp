// Sortie libre (demande du propriétaire du 2 décembre 2026) : partir sans parcours et enregistrer sa sortie, comme
// pendant un guidage. Durée, distance, D+, altitude et vitesse en direct, trace dessinée sur la carte, écran gardé
// allumé, mode poche ; la trace est gardée au fil de l'eau (reprise après un rechargement). À la fin, la sortie va
// dans Mes traces › Sorties (frise, stats, ombre et météo du jour), ou en GPX.
// Limite d'une appli web : écran verrouillé, le navigateur coupe le GPS. Le mode poche (écran noir, allumé) l'évite.
// Chargé à la demande (bouton « Démarrer une sortie » des activités) ; un seul enregistrement à la fois.
import { creerPanneauCarte } from './panneau-carte.js';
import { creerPastilleCouche } from './couches-actives.js';
import { creerEnregistrement, effacerTraceInterrompue, telechargerTrace, traceInterrompue } from './guidage-enregistrement.js';
import { pointsDeTrace, resumeTrace } from './guidage-trace-calcul.js';
import { demanderChoix } from './dialogue.js';
import { formatDate, heureCourte, poser, surLangue, t, ti } from './i18n.js';
import { formatAltitude, formatDistance, imperial, nombre } from './unites.js';
import { altitudeRelief } from './relief-donnees.js';
import { formatDureeReelle, libelleType } from './traces-commun.js';

const CLE = 'montis.sortie-libre';
const SOURCE = 'sortie-libre';
const COUCHES = ['sortie-libre-contour', 'sortie-libre-trace', 'sortie-libre-position'];

let enCours = null; // la sortie en cours (une seule à la fois)

// Chrono « 1:05:09 » ou « 12:09 »
function chrono(secondes) {
  const s = Math.max(0, Math.floor(secondes));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

// Vitesse moyenne (m/s) en km/h, ou en mph : pas l'unité du vent, qui peut être en nœuds
const vitesse = (ms) => (imperial() ? `${nombre(ms * 2.23694, 1)} mph` : `${nombre(ms * 3.6, 1)} km/h`);

// Avant de partir, on s'assure que la position arrive (demande du propriétaire du 3 décembre 2026) : petite fenêtre
// qui la cherche en direct, dit sa précision, explique quoi faire si la localisation est refusée ou coupée, et
// n'autorise le départ qu'une fois une position reçue. → true pour démarrer, false sinon
const PRECISION_BONNE = 30; // m : position reçue, on peut partir
const PRECISION_LIMITE = 100; // m : au-delà, encore imprécise après ATTENTE_IMPRECISE
const ATTENTE_IMPRECISE = 15000;
function verifierPosition() {
  return new Promise((resoudre) => {
    const fond = document.createElement('div');
    fond.className = 'dialogue-fond';
    fond.innerHTML = `
      <div class="dialogue position-verif" role="dialog" aria-modal="true" aria-labelledby="position-verif-titre">
        <h3 id="position-verif-titre" ${ti('sortie-libre.position-titre')}>${t('sortie-libre.position-titre')}</h3>
        <div class="position-verif-etat" data-etat="recherche" role="status" aria-live="polite">
          <i class="position-verif-icone" aria-hidden="true"></i><p></p>
        </div>
        <p class="position-verif-conseil" hidden></p>
        <div class="dialogue-boutons">
          <button type="button" class="para-bouton para-bouton-principal position-verif-go" disabled></button>
          <button type="button" class="para-bouton position-verif-annuler" ${ti('panorama.annuler')}>${t('panorama.annuler')}</button>
        </div>
      </div>`;
    document.body.append(fond);
    const zone = fond.querySelector('.position-verif-etat');
    const texte = zone.querySelector('p');
    const conseil = fond.querySelector('.position-verif-conseil');
    const go = fond.querySelector('.position-verif-go');
    let suivi = null;
    let delai = null;
    let meilleure = null;
    let mode = 'demarrer'; // ou 'reessayer'

    const etat = (nom, cle, variables = {}, cleConseil = null) => {
      zone.dataset.etat = nom;
      poser(texte, cle, variables);
      conseil.hidden = !cleConseil;
      if (cleConseil) poser(conseil, cleConseil);
    };
    const bouton = (cle, actif) => {
      poser(go, cle);
      go.disabled = !actif;
    };
    function arreter() {
      if (suivi !== null) navigator.geolocation.clearWatch(suivi);
      suivi = null;
      clearTimeout(delai);
    }
    function finir(oui) {
      arreter();
      document.removeEventListener('keydown', auClavier);
      fond.remove();
      resoudre(oui);
    }
    function surErreur(erreur) {
      if (meilleure) return; // une position est déjà là : on peut partir
      arreter();
      mode = 'reessayer';
      if (erreur?.code === 1) etat('refus', 'sortie-libre.position-refusee', {}, 'sortie-libre.position-refusee-aide');
      else etat('coupee', 'sortie-libre.position-coupee', {}, 'sortie-libre.position-coupee-aide');
      bouton('sortie-libre.reessayer', true);
    }
    function chercher() {
      meilleure = null;
      mode = 'demarrer';
      etat('recherche', 'sortie-libre.position-recherche');
      bouton('sortie-libre.demarrer-go', false);
      if (!navigator.geolocation) {
        surErreur({ code: 2 });
        return;
      }
      suivi = navigator.geolocation.watchPosition(({ coords }) => {
        if (meilleure && coords.accuracy >= meilleure) return;
        meilleure = coords.accuracy;
        const n = Math.round(coords.accuracy);
        if (coords.accuracy <= PRECISION_BONNE) {
          etat('ok', 'sortie-libre.position-ok', { n }, 'sortie-libre.position-ok-aide');
          bouton('sortie-libre.demarrer-go', true);
          go.focus({ preventScroll: true });
          arreter();
        } else {
          etat('affine', 'sortie-libre.position-affine', { n });
          bouton('sortie-libre.demarrer-go', coords.accuracy <= PRECISION_LIMITE);
        }
      }, surErreur, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
      delai = setTimeout(() => {
        if (meilleure === null) return surErreur({ code: 3 });
        if (meilleure > PRECISION_LIMITE) {
          etat('imprecise', 'sortie-libre.position-imprecise', { n: Math.round(meilleure) }, 'sortie-libre.position-imprecise-aide');
          bouton('sortie-libre.demarrer-quand-meme', true);
        }
      }, ATTENTE_IMPRECISE);
    }
    const auClavier = (event) => { if (event.key === 'Escape') finir(false); };
    go.addEventListener('click', () => (mode === 'reessayer' ? chercher() : finir(true)));
    fond.querySelector('.position-verif-annuler').addEventListener('click', () => finir(false));
    fond.addEventListener('click', (event) => { if (event.target === fond) finir(false); });
    document.addEventListener('keydown', auClavier);
    // Refus déjà connu du navigateur : on le dit tout de suite, sans attendre l'échec
    Promise.resolve(navigator.permissions?.query({ name: 'geolocation' })).then((permission) => {
      if (permission?.state === 'denied') surErreur({ code: 1 });
      else chercher();
    }, () => chercher());
  });
}

// Une trace laissée en cours (page rechargée, appli fermée) : la reprendre au prochain démarrage
export const sortieInterrompue = () => traceInterrompue(CLE);

// `type` : rando, velo, ski ou parapente (types de Mes traces) ; `reprise` : trace interrompue à continuer
export async function demarrerSortieLibre(map, { type }) {
  if (enCours) {
    enCours.montrer();
    return enCours;
  }
  let reprise = null;
  const interrompue = sortieInterrompue();
  if (interrompue) {
    const resume = resumeTrace(interrompue);
    const { choix } = await demanderChoix({
      titre: t('sortie-libre.interrompue-titre'),
      texte: t('sortie-libre.interrompue-texte', { nom: interrompue.nom, distance: formatDistance(resume.distance) }),
      choix: [
        { id: 'reprendre', libelle: t('guidage.reprendre'), principal: true },
        { id: 'terminer', libelle: t('guidage.terminer-ancienne') },
      ],
    });
    if (choix === 'reprendre') reprise = interrompue;
    else if (choix === 'terminer') await finir(interrompue, interrompue.type ?? type);
    else return null;
  }
  // La position doit arriver avant de partir (ou de reprendre)
  if (!(await verifierPosition())) return null;
  if (enCours) return enCours;
  enCours = creerSortie(map, { type: reprise?.type ?? type, reprise });
  return enCours;
}

function creerSortie(map, { type, reprise }) {
  const nom = `${libelleType(type)} · ${formatDate(Date.now(), { day: 'numeric', month: 'short' })}`;
  const enregistrement = creerEnregistrement({ nom, parcours: null, reprise, cle: CLE });
  enregistrement.trace.type = type;
  enregistrement.sauver();
  let surveillance = null;
  let verrou = null;
  let position = null;
  let minuteur = null;
  let suivre = true;

  const panneau = creerPanneauCarte({
    cle: 'sortie-libre-reduit',
    libelle: 'sortie-libre.titre',
    classe: 'bf-outil bf-sortie-libre',
    // La croix cache le panneau ; l'enregistrement continue, la pastille le rappelle (Terminer arrête)
    onFermer: () => cacher(),
  });
  poser(panneau.titre, 'sortie-libre.titre');
  // Le type suit un changement de langue (Paramètres restent ouverts pendant la sortie)
  const nommerType = () => { panneau.meta.textContent = libelleType(type); };
  nommerType();
  const plusDeLangue = surLangue(nommerType);
  panneau.corps.innerHTML = `
    <div class="sortie-libre">
      <p class="note sortie-libre-etat" role="status" aria-live="polite"></p>
      <div class="sortie-libre-chrono"><span ${ti('sortie-libre.duree')}>${t('sortie-libre.duree')}</span><strong data-s="duree">0:00</strong></div>
      <div class="sortie-libre-stats">
        <div><span ${ti('sortie-libre.distance')}>${t('sortie-libre.distance')}</span><strong data-s="distance">—</strong></div>
        <div><span ${ti('sortie-libre.plus')}>${t('sortie-libre.plus')}</span><strong data-s="plus">—</strong></div>
        <div><span ${ti('sortie-libre.altitude')}>${t('sortie-libre.altitude')}</span><strong data-s="altitude">—</strong></div>
        <div><span ${ti('sortie-libre.vitesse')}>${t('sortie-libre.vitesse')}</span><strong data-s="vitesse">—</strong></div>
      </div>
      <p class="sortie-libre-rec"><i aria-hidden="true"></i><span ${ti('guidage.enregistrement')}>${t('guidage.enregistrement')}</span></p>
      <div class="sortie-libre-actions">
        <button type="button" class="para-bouton sortie-libre-recentrer" hidden ${ti('guidage.recentrer')}>${t('guidage.recentrer')}</button>
        <button type="button" class="para-bouton sortie-libre-poche" ${ti('guidage.poche')}>${t('guidage.poche')}</button>
        <button type="button" class="para-bouton sortie-libre-terminer" ${ti('sortie-libre.terminer')}>${t('sortie-libre.terminer')}</button>
      </div>
    </div>
  `;
  const $ = (s) => panneau.corps.querySelector(s);
  const s = (cle) => $(`[data-s="${cle}"]`);
  const etat = $('.sortie-libre-etat');

  // Mode poche : écran noir (presque éteint sur un écran OLED), durée, distance et heure en petit
  const poche = document.createElement('div');
  poche.className = 'guidage-poche';
  poche.hidden = true;
  poche.setAttribute('role', 'button');
  poche.tabIndex = 0;
  poche.innerHTML = `
    <p class="guidage-poche-heure" data-p="heure"></p>
    <p><span ${ti('sortie-libre.duree')}>${t('sortie-libre.duree')}</span><strong data-p="duree">—</strong></p>
    <p><span ${ti('sortie-libre.distance')}>${t('sortie-libre.distance')}</span><strong data-p="distance">—</strong></p>
    <p class="guidage-poche-rec"><i aria-hidden="true"></i><span ${ti('guidage.enregistrement')}>${t('guidage.enregistrement')}</span></p>
    <small ${ti('guidage.poche-aide')}>${t('guidage.poche-aide')}</small>
  `;
  document.body.append(poche);
  const p = (cle) => poche.querySelector(`[data-p="${cle}"]`);

  // Pastille quand le panneau est fermé : la sortie continue, un appui la rouvre, sa ✕ la termine
  const pastille = creerPastilleCouche({
    ordre: -1,
    filtre: false,
    nom: () => `${t('sortie-libre.pastille')} ${s('duree').textContent}`,
    legende: () => '<i class="sortie-libre-point"></i>',
    onOuvrir: () => montrer(),
    onRetirer: () => terminer(),
  });

  // ---------- Carte : la trace et la position ----------
  function assurerCouches() {
    if (map.getSource(SOURCE)) return;
    map.addSource(SOURCE, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: COUCHES[0], type: 'line', source: SOURCE, filter: ['==', ['geometry-type'], 'LineString'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 7, 'line-opacity': 0.85 } });
    map.addLayer({ id: COUCHES[1], type: 'line', source: SOURCE, filter: ['==', ['geometry-type'], 'LineString'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ff4d5e', 'line-width': 4 } });
    map.addLayer({ id: COUCHES[2], type: 'circle', source: SOURCE, filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 8, 'circle-color': '#2f7bff', 'circle-stroke-width': 3, 'circle-stroke-color': '#ffffff' } });
  }
  function dessiner() {
    assurerCouches();
    const lignes = enregistrement.trace.segments.filter((seg) => seg.length > 1).map((seg) => ({
      type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: seg.map(([, lng, lat]) => [lng, lat]) },
    }));
    if (position) lignes.push({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [position.lng, position.lat] } });
    map.getSource(SOURCE).setData({ type: 'FeatureCollection', features: lignes });
  }

  // ---------- Chiffres ----------
  function rendre() {
    const resume = resumeTrace(enregistrement.trace);
    const ecoule = (Date.now() - enregistrement.trace.debut) / 1000;
    s('duree').textContent = chrono(ecoule);
    s('distance').textContent = resume.points ? formatDistance(resume.distance) : '—';
    s('plus').textContent = resume.plus === null ? '—' : formatAltitude(resume.plus);
    s('altitude').textContent = Number.isFinite(position?.altitude) ? formatAltitude(position.altitude) : '—';
    s('vitesse').textContent = ecoule > 60 && resume.distance > 0 ? vitesse(resume.distance / ecoule) : '—';
    p('heure').textContent = heureCourte(Date.now());
    p('duree').textContent = s('duree').textContent;
    p('distance').textContent = s('distance').textContent;
    panneau.definirResume({ nom: t('sortie-libre.titre'), detail: s('distance').textContent, valeur: s('duree').textContent, unite: '' });
    if (pastille.visible) pastille.maj();
  }

  // ---------- Position ----------
  // Altitude lue dans le relief de la carte (tuiles en cache, marche hors ligne dans une zone téléchargée) : plus juste
  // en montagne que celle du GPS, bruitée de 10 à 20 m, qui gonflait le D+ ; celle du GPS seulement en secours
  async function surPosition({ coords }) {
    const instant = Date.now();
    const relief = await altitudeRelief(coords.longitude, coords.latitude, 13).catch(() => null);
    const altitude = Number.isFinite(relief) ? relief : coords.altitude;
    if (!surveillance && surveillance !== 0) return; // sortie terminée pendant la lecture du relief
    position = { lng: coords.longitude, lat: coords.latitude, altitude, precision: coords.accuracy };
    enregistrement.ajouter({ t: instant, lng: position.lng, lat: position.lat, altitude, precision: coords.accuracy });
    if (coords.accuracy > 50) poser(etat, 'guidage.imprecis', { precision: Math.round(coords.accuracy) });
    else etat.textContent = '';
    dessiner();
    rendre();
    if (suivre) map.easeTo({ center: [position.lng, position.lat], duration: 600 });
  }
  function surErreur(erreur) {
    poser(etat, erreur.code === 1 ? 'guidage.refuse' : 'guidage.sans-position');
  }
  async function garderEcranAllume() {
    try {
      verrou = await navigator.wakeLock?.request('screen');
    } catch {
      verrou = null;
    }
  }
  function auRetour() {
    if (document.visibilityState !== 'visible') {
      enregistrement.sauver();
      return;
    }
    garderEcranAllume();
  }
  const quandOnBouge = (event) => {
    if (!event.originalEvent) return;
    suivre = false;
    $('.sortie-libre-recentrer').hidden = false;
  };

  // ---------- Panneau, poche, fin ----------
  function montrer() {
    pastille.montrer(false);
    panneau.afficher();
    rendre();
  }
  function cacher() {
    panneau.masquer();
    pastille.montrer(true);
  }
  function ouvrirPoche(ouvert) {
    poche.hidden = !ouvert;
    rendre();
  }
  async function terminer() {
    const { choix } = await demanderChoix({
      titre: t('sortie-libre.terminer-titre'),
      texte: t('sortie-libre.terminer-texte'),
      choix: [
        { id: 'oui', libelle: t('sortie-libre.terminer'), principal: true },
        { id: 'non', libelle: t('sortie-libre.continuer') },
      ],
    });
    if (choix !== 'oui') return;
    arreter();
    await finir(enregistrement.trace, type);
  }
  function arreter() {
    if (surveillance !== null) navigator.geolocation.clearWatch(surveillance);
    surveillance = null;
    clearInterval(minuteur);
    verrou?.release?.().catch?.(() => {});
    verrou = null;
    enregistrement.sauver();
    document.removeEventListener('visibilitychange', auRetour);
    plusDeLangue();
    map.off('dragstart', quandOnBouge);
    COUCHES.forEach((id) => map.getLayer(id) && map.removeLayer(id));
    if (map.getSource(SOURCE)) map.removeSource(SOURCE);
    poche.remove();
    pastille.montrer(false);
    panneau.masquer();
    panneau.element.remove();
    enCours = null;
  }

  $('.sortie-libre-poche').addEventListener('click', () => ouvrirPoche(true));
  poche.addEventListener('click', () => ouvrirPoche(false));
  poche.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ' || event.key === 'Escape') ouvrirPoche(false);
  });
  $('.sortie-libre-terminer').addEventListener('click', () => terminer());
  $('.sortie-libre-recentrer').addEventListener('click', () => {
    suivre = true;
    $('.sortie-libre-recentrer').hidden = true;
    if (position) map.easeTo({ center: [position.lng, position.lat], zoom: Math.max(map.getZoom(), 14), duration: 600 });
  });

  // Démarrage
  panneau.afficher();
  poser(etat, 'guidage.attente');
  if (!navigator.geolocation) poser(etat, 'guidage.sans-position');
  else surveillance = navigator.geolocation.watchPosition(surPosition, surErreur, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
  garderEcranAllume();
  document.addEventListener('visibilitychange', auRetour);
  map.on('dragstart', quandOnBouge);
  minuteur = setInterval(rendre, 1000);
  dessiner();
  rendre();

  return { montrer, terminer };
}

// Fin d'une sortie : résumé, puis Mes traces, GPX ou suppression. La trace gardée n'est effacée qu'à la fin.
async function finir(trace, type) {
  const resume = resumeTrace(trace);
  if (resume.points < 2) {
    effacerTraceInterrompue(CLE);
    return;
  }
  const morceaux = [formatDistance(resume.distance), formatDureeReelle(resume.duree)];
  if (resume.plus !== null) morceaux.push(`D+ ${formatAltitude(resume.plus)}`);
  let texte = `${trace.nom} : ${morceaux.join(' · ')}`;
  if (resume.trous) texte += `. ${t(resume.trous > 1 ? 'guidage.trous' : 'guidage.trou', { n: resume.trous })}`;
  let gardee = false;
  for (;;) {
    const choix = [
      !gardee && { id: 'traces', libelle: t('sortie-libre.garder'), principal: true },
      { id: 'gpx', libelle: t('guidage.exporter-gpx') },
      { id: 'fin', libelle: gardee ? t('sortie-libre.fermer') : t('sortie-libre.supprimer') },
    ].filter(Boolean);
    const { choix: reponse } = await demanderChoix({ titre: t('sortie-libre.resume-titre'), texte, choix });
    if (reponse === 'traces') {
      try {
        const [{ construireSortie }, { ajouterSortie }] = await Promise.all([import('./sortie-lecture.js'), import('./sorties-stockage.js')]);
        const { points, coupures } = pointsDeTrace(trace);
        await ajouterSortie(construireSortie({ points, coupures, nom: trace.nom, type, format: 'gpx' }));
        gardee = true;
        texte = t('sortie-libre.gardee', { nom: trace.nom });
        window.dispatchEvent(new CustomEvent('montis:sorties-modifiees'));
      } catch (erreur) {
        console.warn('Sortie non gardée :', erreur);
        texte = t('sortie-libre.erreur');
      }
    } else if (reponse === 'gpx') {
      telechargerTrace(trace);
    } else if (reponse === 'fin') {
      if (gardee) {
        effacerTraceInterrompue(CLE);
        return;
      }
      // Supprimer sans l'avoir gardée : on demande une fois
      const { choix: sur } = await demanderChoix({
        titre: t('sortie-libre.supprimer-titre'),
        choix: [{ id: 'oui', libelle: t('sortie-libre.supprimer'), principal: true }, { id: 'non', libelle: t('panorama.annuler') }],
      });
      if (sur === 'oui') {
        effacerTraceInterrompue(CLE);
        return;
      }
    } else return; // fenêtre fermée à côté : la trace reste gardée, reprise au prochain démarrage
  }
}
