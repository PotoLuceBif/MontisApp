// Webcams sur la carte (lot 4.4, onglet Météo) : pins des webcams de Windy et pastilles de groupes, demandés par
// tuiles de la vue au relais api/webcams.js ; un appui ouvre la fiche (dernière image, âge, journée en accéléré),
// un appui sur un groupe s'en rapproche. Le panneau liste les webcams près du centre de la carte. Pastille
// « Webcams · 12 » tant qu'elles sont affichées. Chargé à la première ouverture.
import { Marker } from 'maplibre-gl';
import { t, poser, surLangue } from './i18n.js';
import { langue } from './preferences.js';
import { requete, erreurHttp, messageErreur } from './requete.js';
import { creerPastilleCouche } from './couches-actives.js';
import { auRetourDuReseau } from './hors-ligne.js';
import { creerPinSeul, DECALAGE_PIN } from './pins.js';
import { poserPastilleGroupe } from './groupe-pastille.js';
import { tuilesWebcams, webcamsAutour, ZOOM_MIN } from './webcams-calcul.js';
import { creerVignettes, creditWindy, MINI_WEBCAM, ouvrirWebcam } from './webcam-vue.js';

const GARDE = 10 * 60000; // une tuile reçue vaut 10 minutes, comme chez Vercel
const MAX_TUILES = 12;

export function creerWebcams(map) {
  const panneau = document.createElement('div');
  panneau.className = 'webcams-panneau';
  panneau.innerHTML = `
    <p class="webcams-statut" role="status" aria-live="polite"></p>
    <h3 class="webcams-sous-titre" hidden></h3>
    <div class="webcams-liste"></div>
  `;
  const statut = panneau.querySelector('.webcams-statut');
  const sousTitre = panneau.querySelector('.webcams-sous-titre');
  const liste = panneau.querySelector('.webcams-liste');
  poser(sousTitre, 'webcams.pres-centre');
  panneau.append(creditWindy());

  let actif = false;
  let fermeture = null;
  let controle = null;
  let minuteur = null;
  let enErreur = false;
  const tuiles = new Map(); // « z/x/y » → { recu, webcams }
  const marqueurs = new Map(); // id → { marqueur, w }
  let visibles = [];

  const nombreVue = () => visibles.reduce((total, w) => total + w.n, 0);
  const pastille = creerPastilleCouche({
    ordre: 4,
    nom: () => (enErreur ? t('webcams.court-erreur') : visibles.length ? t('webcams.court-nombre', { n: nombreVue() }) : t('webcams.court')),
    legende: () => MINI_WEBCAM,
    onOuvrir: () => window.dispatchEvent(new CustomEvent('montis:ouvrir-module', { detail: { categorie: 'meteo', module: 'webcams' } })),
    onRetirer: () => fermeture?.(),
  });

  async function tuile({ z, x, y }, signal) {
    const cle = `${z}/${x}/${y}`;
    const gardee = tuiles.get(cle);
    if (gardee && Date.now() - gardee.recu < GARDE) return gardee.webcams;
    const reponse = await requete(`/api/webcams?tuile=${cle}&lang=${langue()}`, { signal });
    if (!reponse.ok) throw erreurHttp(reponse);
    const { webcams = [] } = await reponse.json();
    tuiles.set(cle, { recu: Date.now(), webcams });
    return webcams;
  }

  function vider() {
    marqueurs.forEach(({ marqueur }) => marqueur.remove());
    marqueurs.clear();
    visibles = [];
  }

  function creerMarqueur(w) {
    let element;
    if (w.n > 1) {
      element = document.createElement('button');
      element.type = 'button';
      poserPastilleGroupe(element, w.n, { nouveau: true });
      element.classList.add('rando-groupe', 'webcam-groupe');
      element.setAttribute('aria-label', t('webcams.groupe', { n: w.n }));
      element.addEventListener('click', (event) => {
        event.stopPropagation();
        map.easeTo({ center: [w.lng, w.lat], zoom: Math.min(map.getZoom() + 2, 17), duration: 600 });
      });
    } else {
      const pin = creerPinSeul('webcam');
      element = pin.element;
      element.classList.add('webcam-pin');
      element.setAttribute('role', 'button');
      element.tabIndex = 0;
      element.setAttribute('aria-label', w.titre);
      element.title = w.titre;
      const ouvrir = (event) => {
        event.stopPropagation();
        pin.changerEtat('selected');
        ouvrirWebcam(w, { surFermer: () => pin.changerEtat('') });
      };
      element.addEventListener('click', ouvrir);
      element.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') ouvrir(event);
      });
    }
    const options = w.n > 1 ? { element } : { element, anchor: 'bottom', offset: DECALAGE_PIN };
    return new Marker(options).setLngLat([w.lng, w.lat]).addTo(map);
  }

  function afficher(webcams) {
    const ids = new Set(webcams.map((w) => `${w.id}:${w.n}`));
    for (const [cle, { marqueur }] of marqueurs) {
      if (!ids.has(cle)) {
        marqueur.remove();
        marqueurs.delete(cle);
      }
    }
    for (const w of webcams) {
      const cle = `${w.id}:${w.n}`;
      if (!marqueurs.has(cle)) marqueurs.set(cle, { marqueur: creerMarqueur(w), w });
    }
    visibles = webcams;
    majListe();
  }

  function majListe() {
    const centre = map.getCenter();
    const proches = webcamsAutour(visibles, { lng: centre.lng, lat: centre.lat }).slice(0, 8);
    liste.replaceChildren();
    sousTitre.hidden = !proches.length;
    if (proches.length) liste.append(creerVignettes(proches, { surChoix: (w) => ouvrirWebcam(w) }));
    if (!enErreur) {
      if (map.getZoom() < ZOOM_MIN) poser(statut, 'webcams.rapprocher');
      else if (!visibles.length) poser(statut, 'webcams.aucune');
      else poser(statut, 'webcams.nombre', { n: nombreVue() });
    }
    if (pastille.visible) pastille.maj();
  }

  async function charger() {
    if (!actif) return;
    controle?.abort();
    if (map.getZoom() < ZOOM_MIN) {
      vider();
      enErreur = false;
      majListe();
      return;
    }
    controle = new AbortController();
    const { signal } = controle;
    const b = map.getBounds();
    const centre = map.getCenter();
    const demandees = tuilesWebcams({ ouest: b.getWest(), sud: b.getSouth(), est: b.getEast(), nord: b.getNorth() }, map.getZoom(), centre, MAX_TUILES);
    if (!marqueurs.size) poser(statut, 'webcams.chargement');
    const resultats = await Promise.allSettled(demandees.map((d) => tuile(d, signal)));
    if (signal.aborted || !actif) return;
    const recues = resultats.filter((r) => r.status === 'fulfilled');
    enErreur = !recues.length && resultats.length > 0;
    if (enErreur) {
      const raison = resultats.find((r) => r.status === 'rejected')?.reason;
      poser(statut, 'webcams.indisponible', { message: messageErreur(raison) });
      statut.classList.add('erreur');
      if (pastille.visible) pastille.maj();
      return;
    }
    statut.classList.remove('erreur');
    // Une même webcam peut revenir de deux tuiles : gardée une fois
    const vues = new Map();
    recues.flatMap((r) => r.value).forEach((w) => vues.set(w.id, w));
    afficher([...vues.values()]);
  }

  const planifier = () => {
    clearTimeout(minuteur);
    minuteur = setTimeout(charger, 350);
  };
  const surMouvement = planifier;
  // Autre langue : titres de Windy et textes refaits (les tuiles gardées sont dans l'ancienne langue)
  surLangue(() => {
    tuiles.clear();
    if (!actif) return;
    vider();
    charger();
  });
  auRetourDuReseau(() => {
    if (actif && enErreur) charger();
  });

  return {
    id: 'webcams',
    reseauRequis: true,
    labelCle: 'webcams.titre',
    icone: 'webcam',
    panneau,
    activer({ onFermer } = {}) {
      actif = true;
      fermeture = onFermer ?? null;
      enErreur = false;
      pastille.montrer(true);
      map.on('moveend', surMouvement);
      charger();
    },
    desactiver() {
      actif = false;
      controle?.abort();
      clearTimeout(minuteur);
      map.off('moveend', surMouvement);
      vider();
      pastille.montrer(false);
    },
  };
}
