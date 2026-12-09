import { distance } from './rando-api.js';
import { creerVisiteStation } from './visite-station.js';
import { boutonExposition, evaluerExposition } from './exposition.js';
import { lire, ecrire } from './reglages.js';
import { creerBlocWebcams } from './webcam-vue.js';
import { creerFavoris, creerFicheLieu, creerItemLieu, creerNiveaux, creerPosition, el, km, stat } from './fiche-lieu.js';
import { contientMot, creerRechercheLieux, creerReperesZone, lieuxDansLaVue, normaliser, scoreRecherche } from './zone-lieux.js';
import { chargerNeige, creerBlocNeige, chargerRisque, creerBlocRisque } from './ski-conditions.js';
import { formatAltitude, valeurAltitude } from './unites.js';
import { locale, langue, surPreferences } from './preferences.js';
import { t, ta, ti, poser } from './i18n.js';
import { annoncerOutilActivite } from './outil-activite.js';
import { requete as requeteReseau } from './requete.js';
import { creerSkiRando } from './activite-skirando.js';
import { etat } from './options-carte.js';
import { enAttente } from './demandes.js';
import { chargerBulletin, chargerNeigeRecente, creerBulletinDetaille } from './bulletin-detaille.js';
import { zonesExposees } from './bulletin-calcul.js';
import { messageErreur } from './requete.js';
import { chargerMeteoStation, creerBlocMeteoStation, messageMeteoStation, ouvrirMeteoLieu } from './station-meteo.js';

const URL_STATIONS = '/data/stations-ski.json';
const URL_PHOTON = 'https://photon.komoot.io/api/';
const MAX_RESULTATS = 25;
const MAX_LISTE_ZONE = 30;
const DISTANCE_DOUBLON_M = 5000;
const DISTANCE_DOMAINE_PROCHE_M = 10000;
const CHEVRON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
// Pas de bulletin publié : la neige récente s'affiche seule
const NOTE_NEIGE = { noteNeige: 'bulletin.neige-note-station' };
const BULLETIN_VIDE = { niveaux: [], orientations: [], problemes: [], activite: [], manteau: [], meteo: [], tendance: { type: null, texte: [] }, max: 0 };

const ICONE_RECHERCHE = '<svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10.8" cy="10.8" r="6.3"/><path d="m16 16 4.5 4.5"/></svg>';
const ICONE_ZONE = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4"/><circle cx="12" cy="12" r="2.6"/></svg>';

const FILTRES = [
  ['tous', 'ski.filtre-tous'],
  ['alpin', 'ski.filtre-alpin'],
  ['nordique', 'ski.filtre-fond'],
];
const ONGLETS_FICHE = [
  ['domaine', 'ski.onglet-domaine'],
  ['neige', 'ski.onglet-neige'],
  ['securite', 'ski.onglet-securite'],
  ['meteo', 'ski.onglet-meteo'],
];

const tailleStation = ({ properties: s }) => (s.kmAlpin || 0) + (s.kmNordique || 0) + (s.remontees || 0);

const metres = formatAltitude;

function typeStation(station) {
  if (station.alpin && station.nordique) return { court: t('ski.type-mixte'), couleur: '#7a4bb7' };
  if (station.alpin) return { court: t('ski.type-alpin'), couleur: '#2f6fc4' };
  if (station.nordique) return { court: t('ski.type-fond'), couleur: '#2e9e5b' };
  return { court: t('ski.type-station'), couleur: '#6b706c', generique: true };
}

function nomPays(code) {
  if (!code) return '';
  try {
    return new Intl.DisplayNames([locale()], { type: 'region' }).of(code) || '';
  } catch {
    return '';
  }
}

function lienExterne(texte, url) {
  const a = el('a', null, texte);
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

function urlSite(site) {
  if (!site) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(site) ? site : `https://${site}`);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

// Résultat de Photon mis au format des stations du fichier local
function stationPhoton(feature) {
  const p = feature.properties || {};
  const types = { N: 'node', W: 'way', R: 'relation' };
  return {
    type: 'Feature',
    geometry: feature.geometry,
    properties: {
      nom: p.name,
      lieu: p.city || p.county,
      region: p.state,
      pays: p.countrycode,
      site: p.website,
      osm: types[p.osm_type] && p.osm_id ? `${types[p.osm_type]}/${p.osm_id}` : undefined,
    },
  };
}

function estStationPhoton(feature) {
  const p = feature.properties || {};
  return (
    ((p.osm_key === 'leisure' && p.osm_value === 'ski_resort') ||
      (p.osm_key === 'landuse' && p.osm_value === 'winter_sports') ||
      (p.osm_key === 'site' && p.osm_value === 'piste')) &&
    p.name &&
    feature.geometry?.type === 'Point' &&
    feature.geometry.coordinates?.every(Number.isFinite)
  );
}

function creerSkiPiste(map, { fermerMenu = () => {} } = {}) {
  let actif = false;
  let ecouteurPose = false;
  let chargement = null;
  let index = [];
  let etatZone = 'repos'; // repos | chargement | ok | erreur
  let numeroZone = 0;
  let zonePerimee = false;
  let limitesZone = null;
  let stationsZone = [];
  let ongletFiche = 'domaine';
  let conditions = {}; // par onglet : { feature, statut : chargement | ok | erreur, donnees }
  let bulletinOuvert = !!lire('ski-bulletin-ouvert', false);
  let filtre = lire('ski-filtre', 'tous');
  const favoris = creerFavoris('ski-favoris');
  const visite = creerVisiteStation(map);
  const reperes = creerReperesZone(map, {
    pin: 'station',
    titreGroupe: (nombre) => t('ski.proximite', { n: nombre }),
    libelleGroupe: (nombre) => t('ski.regroupees', { n: nombre }),
    resume({ properties: station }) {
      const lignes = [];
      if (station.kmAlpin) lignes.push([t('ski.pistes-alpines'), km(station.kmAlpin)]);
      if (station.kmNordique) lignes.push([t('ski.ski-fond'), km(station.kmNordique)]);
      if (station.remontees) lignes.push([t('ski.remontees'), String(station.remontees)]);
      if (station.altMax) lignes.push([t('ski.alt-max'), metres(station.altMax)]);
      return lignes;
    },
    surChoix: (feature, deplacer) => fiche.ouvrir(feature, deplacer),
  });

  // ---------- Panneau du menu ----------
  const panneau = el('div', 'rando ski');
  // Même ordre que les autres activités (3 décembre 2026) : partir, puis trouver une station
  panneau.innerHTML = `
    <button type="button" class="para-bouton parcours-sortie-libre"><i aria-hidden="true"></i><span ${ti('sortie-libre.demarrer')}>${t('sortie-libre.demarrer')}</span></button>
    <h4 class="activite-titre" ${ti('ski.trouver-station')}>${t('ski.trouver-station')}</h4>
    <label class="ski-champ">
      ${ICONE_RECHERCHE}
      <input type="text" class="rando-champ" ${ta('placeholder', 'ski.placeholder')}
        autocomplete="off" spellcheck="false" inputmode="search" ${ta('aria-label', 'ski.chercher-aria')}
        role="combobox" aria-autocomplete="list" aria-controls="ski-liste" aria-expanded="false">
    </label>
    <div class="rando-liste" id="ski-liste" role="listbox" ${ta('aria-label', 'ski.trouvees')} hidden></div>
    <section class="ski-favoris" ${ta('aria-label', 'ski.favoris-aria')} hidden>
      <h3 class="ski-favoris-titre" ${ti('ski.favoris')}>${t('ski.favoris')}</h3>
      <div class="rando-liste ski-favoris-liste" role="listbox" ${ta('aria-label', 'ski.favoris-aria')}></div>
    </section>
    <div class="ski-zone">
      <div class="segments ski-filtres" role="group" ${ta('aria-label', 'ski.type-domaine')}>
        ${FILTRES.map(([id, cle]) => `<button type="button" class="ski-filtre" data-filtre="${id}" ${ti(cle)}>${t(cle)}</button>`).join('')}
      </div>
      <div class="rando-actions-principales">
        <button type="button" class="rando-zone-bouton rando-action-principale">
          ${ICONE_ZONE}
          <span class="rando-zone-libelle">${t('ski.dans-zone')}</span>
        </button>
      </div>
    </div>
    <p class="note rando-aide" role="status" aria-live="polite" hidden></p>
    <div class="rando-liste ski-zone-liste" role="listbox" ${ta('aria-label', 'ski.de-la-zone')} hidden></div>
    <p class="note ski-credits" ${ti('ski.credits')}>${t('ski.credits')}</p>
  `;
  const champ = panneau.querySelector('.rando-champ');
  const liste = panneau.querySelector('.rando-liste');
  const boutonZone = panneau.querySelector('.rando-zone-bouton');
  const libelleZone = panneau.querySelector('.rando-zone-libelle');
  const aide = panneau.querySelector('.rando-aide');
  const listeZone = panneau.querySelector('.ski-zone-liste');
  const sectionFavoris = panneau.querySelector('.ski-favoris');
  const listeFavoris = panneau.querySelector('.ski-favoris-liste');
  const boutonsFiltre = panneau.querySelectorAll('.ski-filtre');

  // ---------- Données ----------
  function chargerStations() {
    if (!chargement) {
      chargement = fetch(new URL(URL_STATIONS, window.location.origin).href)
        .then((reponse) => {
          if (!reponse.ok) throw new Error(`HTTP ${reponse.status}`);
          return reponse.json();
        })
        .then((donnees) => {
          index = donnees.features.map((feature) => ({
            feature,
            nom: normaliser(feature.properties.nom),
            lieu: normaliser(`${feature.properties.lieu || ''} ${feature.properties.region || ''}`),
          }));
        })
        .catch((erreur) => {
          chargement = null; // la prochaine recherche retentera le téléchargement
          throw erreur;
        });
    }
    return chargement;
  }

  function chercherDansFichier(texte) {
    const requete = normaliser(texte);
    if (!requete) return [];
    return index
      .map((entree) => ({ entree, score: scoreRecherche(entree, requete) }))
      .filter(({ score }) => score !== null)
      .sort((a, b) => a.score - b.score || tailleStation(b.entree.feature) - tailleStation(a.entree.feature))
      .slice(0, MAX_RESULTATS)
      .map(({ entree }) => entree.feature);
  }

  function domaineProche(feature) {
    let meilleur = null;
    for (const { feature: candidat } of index) {
      if (candidat === feature || !tailleStation(candidat)) continue;
      if (distance(feature.geometry.coordinates, candidat.geometry.coordinates) > DISTANCE_DOMAINE_PROCHE_M) continue;
      if (!meilleur || tailleStation(candidat) > tailleStation(meilleur)) meilleur = candidat;
    }
    return meilleur;
  }

  // ---------- Fiche (en bas de la carte) ----------
  const fiche = creerFicheLieu(map, {
    id: 'ski-fiche',
    visite,
    textes: {
      get visiter() { return t('ski.visiter'); },
      get fermer() { return t('ski.fermer'); },
      get chercher() { return t('ski.chercher'); },
      get detail() { return t('ski.detail'); },
    },
    decrire({ properties: station }) {
      return {
        badge: typeStation(station),
        situation: [station.lieu, station.region, nomPays(station.pays)].filter(Boolean).join(' · '),
      };
    },
    peutVisiter: (feature) => !!feature?.properties.pistes,
    ouvrirMeteo: (feature) => ouvrirPrevisions(feature),
    favoris,
    creerRecherche: (options) => creerRecherche(options),
    surChoix: () => chargerConditions(),
    surChangement: () => actualiserMarqueurs(),
    surFavori: () => rendreFavoris(),
    rendreCorps(carte) {
      const onglets = el('div', 'segments ski-onglets');
      onglets.setAttribute('role', 'tablist');
      onglets.setAttribute('aria-label', t('ski.infos'));
      for (const [id, cle] of ONGLETS_FICHE) {
        const onglet = el('button', id === ongletFiche ? 'actif' : '', t(cle));
        onglet.type = 'button';
        onglet.setAttribute('role', 'tab');
        onglet.setAttribute('aria-selected', String(id === ongletFiche));
        onglet.addEventListener('click', () => {
          ongletFiche = id;
          chargerConditions();
          fiche.rendre();
        });
        onglets.append(onglet);
      }
      carte.append(onglets);

      const contenu = el('div', 'ski-fiche-contenu');
      contenu.setAttribute('role', 'tabpanel');
      if (ongletFiche === 'neige') contenu.append(creerOngletNeige());
      else if (ongletFiche === 'securite') contenu.append(creerOngletSecurite());
      else if (ongletFiche === 'meteo') contenu.append(creerOngletMeteo());
      else contenu.append(...creerOngletDomaine());
      carte.append(contenu);
      return contenu;
    },
    rendreActions(actions, contenu, feature) {
      const station = feature.properties;
      // La visite garde son propre bouton « Ombre du soleil »
      if (!fiche.enVisite) {
        const exposition = boutonExposition(() => {
          fiche.fermer();
          evaluerExposition(map, {
            centre: feature.geometry.coordinates,
            rayon: tailleStation(feature) ? 4000 : 2000,
            retour: () => fiche.ouvrir(feature, false),
          });
        }, 'point-lien lien-exposition fiche-exposition');
        actions.append(exposition);
      }
      if (!tailleStation(feature)) {
        const domaine = domaineProche(feature);
        if (domaine) {
          const voir = el('button', 'fiche-copier', t('ski.voir-domaine', { nom: domaine.properties.nom }));
          voir.type = 'button';
          voir.addEventListener('click', () => fiche.ouvrir(domaine, true));
          actions.append(voir);
        } else if (ongletFiche === 'domaine') {
          contenu.append(el('div', 'rando-attente', t('ski.sans-detail')));
        }
      }
      const liens = el('span', 'fiche-liens');
      const site = urlSite(station.site);
      if (site) liens.append(lienExterne(t('ski.site'), site));
      if (station.osm) liens.append(lienExterne('OpenStreetMap', `https://www.openstreetmap.org/${station.osm}`));
      if (liens.children.length) actions.append(liens);
    },
  });

  // ---------- Onglets de la fiche ----------
  function creerOngletDomaine() {
    const station = fiche.choisi.properties;
    const blocs = [];
    const stats = el('div', 'rando-stats');
    if (station.kmAlpin) stats.append(stat(km(station.kmAlpin), t('ski.pistes-alpines')));
    if (station.kmNordique) stats.append(stat(km(station.kmNordique), t('ski.ski-fond')));
    if (station.remontees) stats.append(stat(String(station.remontees), t('ski.remontees')));
    if (station.altMin && station.altMax) {
      const bas = valeurAltitude(station.altMin);
      stats.append(stat(`${bas} – ${metres(station.altMax)}`, t('ski.altitudes')));
    } else if (station.altMax) {
      stats.append(stat(metres(station.altMax), t('ski.alt-max')));
    }
    if (stats.children.length) blocs.push(stats);
    if (station.niveaux) blocs.push(creerNiveaux(station.niveaux));
    if (fiche.enVisite && visite.communes().length) {
      blocs.push(el('div', 'rando-diff', t('ski.communes', { liste: visite.communes().join(', ') })));
    }
    blocs.push(creerPosition(map, fiche.choisi.geometry.coordinates));
    // Webcams autour de la station (lot 4.4), visite possible ou non ; rien s'il n'y en a pas
    const [lng, lat] = fiche.choisi.geometry.coordinates;
    blocs.push(creerBlocWebcams({ lng, lat }, { km: 6 }));
    return blocs;
  }

  function creerOngletNeige() {
    const etat = conditions.neige?.feature === fiche.choisi ? conditions.neige : null;
    if (etat?.statut === 'ok') return creerBlocNeige(etat.donnees);
    if (etat?.statut === 'erreur') return el('div', 'rando-attente', t('ski.neige-erreur'));
    const attente = el('div', 'rando-attente');
    attente.append(el('span', 'rech-attente'), t('ski.neige-chargement'));
    return attente;
  }

  function creerOngletMeteo() {
    const etat = conditions.meteo?.feature === fiche.choisi ? conditions.meteo : null;
    if (etat?.statut === 'ok') {
      const feature = fiche.choisi;
      return creerBlocMeteoStation(etat.donnees, { surPrevisions: () => ouvrirPrevisions(feature) });
    }
    if (etat?.statut === 'erreur') return el('div', 'rando-attente', messageMeteoStation(etat.erreur));
    const attente = el('div', 'rando-attente');
    attente.append(el('span', 'rech-attente'), t('station-meteo.chargement'));
    return attente;
  }

  // Météo › Conditions locales sur la station ; sa croix ramène à la fiche, sur l'onglet Météo. Pendant une visite,
  // la fiche reste : la visite continue derrière le panneau Météo
  function ouvrirPrevisions(feature) {
    const enVisite = fiche.enVisite;
    if (!enVisite) fiche.fermer();
    ouvrirMeteoLieu(feature.geometry.coordinates, () => {
      ongletFiche = 'meteo';
      if (enVisite) fiche.rendre();
      else if (actif) fiche.ouvrir(feature, false);
    });
  }

  function creerOngletSecurite() {
    const bloc = el('div', 'ski-securite');
    const station = fiche.choisi.properties;
    const etat = conditions.risque?.feature === fiche.choisi ? conditions.risque : null;
    if (!station.massif || etat?.statut === 'ok') {
      bloc.append(creerBlocRisque(station.massif ? etat.donnees : null, station));
      if (station.massif) bloc.append(...creerBlocBulletin(fiche.choisi));
    } else if (etat?.statut === 'erreur') {
      bloc.append(el('div', 'rando-attente', t('ski.risque-erreur')));
    } else {
      const attente = el('div', 'rando-attente');
      attente.append(el('span', 'rech-attente'), t('ski.risque-chargement'));
      bloc.append(attente);
    }

    bloc.append(el('p', 'ski-conditions-note', t('ski.pentes-note')));
    return bloc;
  }

  // ---------- Bulletin détaillé du massif de la station ----------
  // Comme « Avalanches ici » du ski de rando ; pendant une visite, ses pentes s'affichent sur le décor.
  // Mis à jour sur place : redessiner la fiche ferait sauter son défilement.
  function chargerBulletinStation(feature) {
    const cle = `${feature.properties.massif}/${langue()}`;
    if (conditions.bulletin?.feature === feature && conditions.bulletin.cle === cle) return conditions.bulletin.promesse;
    const promesse = Promise.allSettled([
      chargerBulletin(feature.properties.massif, langue()),
      chargerNeigeRecente(feature.geometry.coordinates),
    ]).then(([bulletin, neige]) => {
      if (bulletin.status === 'rejected') throw bulletin.reason;
      return { bulletin: bulletin.value, neige: neige.status === 'fulfilled' ? neige.value : null };
    });
    conditions.bulletin = { feature, cle, promesse };
    promesse.catch((erreur) => {
      console.warn('Bulletin détaillé de la station :', erreur);
      if (conditions.bulletin?.promesse === promesse) conditions.bulletin = null; // le prochain dépliage réessaie
    });
    return promesse;
  }

  function remplirBulletin(detail, feature) {
    detail.hidden = !bulletinOuvert;
    if (!bulletinOuvert || detail.dataset.rempli) return;
    detail.dataset.rempli = '1';
    const attente = el('div', 'rando-attente');
    attente.append(el('span', 'rech-attente'), t('bulletin.chargement'));
    detail.replaceChildren(attente);
    chargerBulletinStation(feature).then(({ bulletin, neige }) => {
      if (!bulletin) {
        detail.replaceChildren(el('div', 'rando-attente', t('bulletin.absent')));
        if (neige) detail.append(creerBulletinDetaille(BULLETIN_VIDE, neige, null, NOTE_NEIGE));
        return;
      }
      const zones = zonesExposees(bulletin);
      const carte = fiche.enVisite && zones.length ? {
        actif: visite.pentesBulletinActives(),
        basculer: (evenement) => {
          const actif = !visite.pentesBulletinActives();
          visite.pentesBulletin(actif ? zones : null);
          evenement.currentTarget.setAttribute('aria-pressed', String(actif));
          evenement.currentTarget.textContent = t(actif ? 'bulletin.carte-masquer' : 'bulletin.carte-voir');
        },
      } : null;
      detail.replaceChildren(creerBulletinDetaille(bulletin, neige, carte, NOTE_NEIGE));
    }, (erreur) => {
      delete detail.dataset.rempli;
      detail.replaceChildren(el('div', 'rando-attente', t('bulletin.erreur', { raison: messageErreur(erreur) })));
    });
  }

  function creerBlocBulletin(feature) {
    const bouton = el('button', 'skirando-bulletin-bouton');
    bouton.type = 'button';
    bouton.innerHTML = CHEVRON;
    bouton.prepend(el('span', null, t('bulletin.detaille')));
    bouton.setAttribute('aria-expanded', String(bulletinOuvert));
    const detail = el('div', 'skirando-bulletin');
    bouton.addEventListener('click', () => {
      bulletinOuvert = !bulletinOuvert;
      ecrire('ski-bulletin-ouvert', bulletinOuvert);
      bouton.setAttribute('aria-expanded', String(bulletinOuvert));
      remplirBulletin(detail, feature);
    });
    remplirBulletin(detail, feature);
    return [bouton, detail];
  }

  // Les conditions ne se chargent qu'à l'ouverture de leur onglet, pour limiter les appels
  function chargerConditions() {
    const feature = fiche.choisi;
    if (!feature) return;
    const charger = (cle, promesse) => {
      if (conditions[cle]?.feature === feature && conditions[cle].statut !== 'erreur') return;
      conditions[cle] = { feature, statut: 'chargement' };
      // Une réponse arrivée après un changement de station ne doit jamais s'afficher sur la nouvelle
      const toujoursAttendue = () => conditions[cle]?.feature === feature;
      promesse()
        .then((donnees) => { if (toujoursAttendue()) conditions[cle] = { feature, statut: 'ok', donnees }; })
        .catch((erreur) => {
          if (toujoursAttendue()) conditions[cle] = { feature, statut: 'erreur', erreur };
          console.warn('Conditions de la station :', erreur);
        })
        .finally(() => {
          if (fiche.choisi === feature && ongletFiche === (cle === 'risque' ? 'securite' : cle)) fiche.rendre();
        });
    };
    if (ongletFiche === 'neige') charger('neige', () => chargerNeige(feature));
    if (ongletFiche === 'meteo') charger('meteo', () => chargerMeteoStation(feature.geometry.coordinates));
    if (ongletFiche === 'securite' && feature.properties.massif) {
      charger('risque', () => chargerRisque(feature.properties.massif));
    }
  }

  // ---------- Favoris ----------
  // Sous le champ quand il est vide ; un favori disparu de la source est simplement ignoré
  function rendreFavoris() {
    const stations = favoris.ids()
      .map((id) => index.find((entree) => entree.feature.properties.id === id)?.feature)
      .filter(Boolean);
    listeFavoris.replaceChildren(...stations.map((feature, i) => creerItem(feature, `ski-favori-${i}`)));
    sectionFavoris.hidden = !stations.length || champ.value.trim().length >= 2;
  }

  // ---------- Filtre de la zone ----------
  function stationsFiltrees() {
    return filtre === 'tous' ? stationsZone : stationsZone.filter((feature) => feature.properties[filtre]);
  }

  function majFiltres() {
    boutonsFiltre.forEach((bouton) => {
      const actif = bouton.dataset.filtre === filtre;
      bouton.classList.toggle('actif', actif);
      bouton.setAttribute('aria-pressed', String(actif));
    });
  }

  // ---------- Repères sur la carte ----------
  function actualiserMarqueurs() {
    if (!actif || fiche.enVisite) reperes.retirer();
    else reperes.actualiser(stationsFiltrees(), fiche.choisi);
  }

  // ---------- Recherche dans la zone visible ----------
  function rendreZone() {
    let texte = '';
    if (etatZone === 'chargement') texte = t('ski.recherche-zone');
    else if (etatZone === 'erreur') texte = t('ski.zone-erreur');
    else if (etatZone === 'ok') {
      const nombre = stationsFiltrees().length;
      const total = nombre ? t('ski.n-trouvees', { n: nombre }) : t('ski.aucune');
      texte = t(zonePerimee ? 'ski.zone-precedente' : 'ski.cette-zone', { total });
    }
    // Les plus grandes d'abord : à petite échelle, la zone en contient des centaines
    const stations = etatZone === 'ok' ? [...stationsFiltrees()].sort((a, b) => tailleStation(b) - tailleStation(a)) : [];
    if (stations.length > MAX_LISTE_ZONE) texte += t('ski.plus-grandes', { n: MAX_LISTE_ZONE });
    listeZone.hidden = !stations.length;
    listeZone.replaceChildren(...stations.slice(0, MAX_LISTE_ZONE).map((feature, i) => creerItem(feature, `ski-zone-${i}`)));
    aide.textContent = texte;
    aide.hidden = !texte;
    boutonZone.disabled = etatZone === 'chargement';
    poser(libelleZone, etatZone === 'chargement' ? 'ski.recherche' : 'ski.dans-zone');
  }

  async function rechercherZone() {
    if (!actif) return;
    annoncerOutilActivite();
    if (fiche.enVisite) fiche.quitterVisite();
    const numero = ++numeroZone;
    recherchePanneau.effacer();
    etatZone = 'chargement';
    rendreZone();
    try {
      await chargerStations();
      if (!actif || numero !== numeroZone) return;
    } catch (erreur) {
      if (!actif || numero !== numeroZone) return;
      etatZone = 'erreur';
      console.warn('Stations de ski :', erreur);
      rendreZone();
      return;
    }

    stationsZone = lieuxDansLaVue(map, index.map(({ feature }) => feature));
    limitesZone = map.getBounds();
    zonePerimee = false;
    etatZone = 'ok';
    rendreZone();
    actualiserMarqueurs();
    if (stationsFiltrees().length && window.matchMedia('(max-width: 640px)').matches) {
      document.getElementById('menu-fermer')?.click();
    }
  }

  function signalerDeplacement() {
    if (!actif) return;
    if (etatZone === 'ok' && limitesZone) {
      // Zoomer dans la zone déjà cherchée ne rend pas les résultats caducs
      const limites = map.getBounds();
      zonePerimee = !(limitesZone.contains(limites.getNorthEast()) && limitesZone.contains(limites.getSouthWest()));
      rendreZone();
    }
    actualiserMarqueurs();
  }

  // ---------- Recherche par nom ----------
  function creerItem(feature, identifiant) {
    const station = feature.properties;
    const pistes = (station.kmAlpin || 0) + (station.kmNordique || 0);
    const type = typeStation(station);
    return creerItemLieu({
      feature,
      identifiant,
      sous: [
        type.generique ? '' : type.court,
        pistes ? km(pistes) : '',
        station.region || station.lieu || nomPays(station.pays),
      ].filter(Boolean).join(' · '),
      peutVisiter: !!station.pistes,
      descriptionVisiteImpossible: t('ski.visite-impossible'),
      localiser: (lieu) => fiche.localiser(lieu),
      visiter: (lieu) => fiche.visiter(lieu),
    });
  }

  // Le fichier répond tout de suite ; Photon complète ensuite avec les stations
  // connues seulement d'OpenStreetMap (Flaine, Les Saisies…) et tolère les fautes de frappe.
  function completerAvecPhoton(resultatsLocaux, trouvees, requete) {
    const mots = requete.split(' ');
    const retenues = [...resultatsLocaux];
    for (const feature of trouvees.filter(estStationPhoton)) {
      const nom = normaliser(feature.properties.name);
      if (resultatsLocaux.length && !mots.every((mot) => contientMot(nom, mot))) continue;
      const doublon = retenues.some(
        (existante) => distance(existante.geometry.coordinates, feature.geometry.coordinates) < DISTANCE_DOUBLON_M
      );
      if (!doublon) retenues.push(stationPhoton(feature));
    }
    return retenues.slice(0, MAX_RESULTATS);
  }

  // Un champ et sa liste de résultats : celui du menu et celui de la fiche fonctionnent pareil
  function creerRecherche(options) {
    return creerRechercheLieux({
      ...options,
      charger: chargerStations,
      chercherLocal: chercherDansFichier,
      completer(texte, signal) {
        const centre = map.getCenter();
        const url =
          `${URL_PHOTON}?q=${encodeURIComponent(texte)}&limit=15&lang=${langue()}&lat=${centre.lat.toFixed(3)}&lon=${centre.lng.toFixed(3)}` +
          '&osm_tag=leisure:ski_resort&osm_tag=landuse:winter_sports&osm_tag=site:piste';
        return requeteReseau(url, { signal }).then((reponse) => {
          if (!reponse.ok) throw new Error(`HTTP ${reponse.status}`);
          return reponse.json();
        });
      },
      fusionner: (locaux, photon, texte) => completerAvecPhoton(locaux, photon.features || [], normaliser(texte)),
      creerItem,
      textes: { get attente() { return t('ski.recherche-stations'); }, vide: (texte) => t('ski.aucune-pour', { texte }) },
      peutVisiter: (feature) => !!feature.properties.pistes,
      visiter: (feature) => fiche.visiter(feature),
      localiser: (feature) => fiche.localiser(feature),
    });
  }

  const recherchePanneau = creerRecherche({ champ, liste, prefixe: 'ski-suggestion' });

  champ.addEventListener('input', rendreFavoris);

  boutonsFiltre.forEach((bouton) => {
    bouton.addEventListener('click', () => {
      filtre = bouton.dataset.filtre;
      ecrire('ski-filtre', filtre);
      majFiltres();
      rendreZone();
      actualiserMarqueurs();
    });
  });
  majFiltres();

  boutonZone.addEventListener('click', rechercherZone);
  // Partir sans parcours et enregistrer sa journée (3 décembre 2026) : la sortie ira dans Mes traces, en Ski
  panneau.querySelector('.parcours-sortie-libre').addEventListener('click', () => {
    fermerMenu();
    import('./sortie-libre.js').then((m) => m.demarrerSortieLibre(map, { type: 'ski' }))
      .catch((erreur) => console.warn('Sortie libre indisponible :', erreur));
  });
  surPreferences(() => {
    rendreZone();
    rendreFavoris();
  });

  // ---------- Cycle de vie de l'activité ----------
  return {
    id: 'ski',
    labelCle: 'ski.titre',
    icone: 'ski',
    panneau,
    activer() {
      actif = true;
      fiche.activer();
      if (!ecouteurPose) {
        map.on('moveend', signalerDeplacement);
        ecouteurPose = true;
      }
      chargerStations()
        .then(rendreFavoris)
        .catch((erreur) => console.warn('Stations de ski :', erreur));
    },
    desactiver() {
      actif = false;
      numeroZone++;
      fiche.desactiver();
      recherchePanneau.effacer();
      etatZone = 'repos';
      zonePerimee = false;
      limitesZone = null;
      stationsZone = [];
      conditions = {};
      reperes.retirer();
      rendreZone();
    },
  };
}

// ---------- Pratiques : Piste, Ski de rando ----------
const PRATIQUES = [['piste', 'ski.pratique-piste'], ['skirando', 'skirando.pratique']];
// Demandes adressées au ski de rando (Mes traces, lien partagé, « Y aller ») : elles le choisissent
const DEMANDES_RANDO = ['ouvrir-parcours-skirando', 'parcours-partage-skirando', 'itineraire-skirando'];
const CLE_PENTES_AUTO = 'skirando-pentes-auto';

export function creerActiviteSki(map, outils) {
  const piste = creerSkiPiste(map, outils);
  const rando = creerSkiRando(map, outils);
  let pratique = PRATIQUES.some(([id]) => id === lire('ski-pratique', 'piste')) ? lire('ski-pratique', 'piste') : 'piste';
  let actif = false;

  const panneau = el('div', 'ski-activite');
  const choix = el('div', 'segments ski-pratiques');
  choix.setAttribute('role', 'group');
  choix.setAttribute('aria-label', t('ski.pratique'));
  for (const [id, cle] of PRATIQUES) {
    const bouton = el('button', null);
    bouton.type = 'button';
    bouton.dataset.pratique = id;
    poser(bouton, cle);
    bouton.addEventListener('click', () => choisir(id));
    choix.append(bouton);
  }
  panneau.append(choix, piste.panneau, rando.panneau);
  const courant = () => (pratique === 'skirando' ? rando : piste);

  function afficher() {
    piste.panneau.hidden = pratique !== 'piste';
    rando.panneau.hidden = pratique !== 'skirando';
    choix.querySelectorAll('button').forEach((bouton) => {
      const choisi = bouton.dataset.pratique === pratique;
      bouton.classList.toggle('actif', choisi);
      bouton.setAttribute('aria-pressed', String(choisi));
    });
  }

  // Les pentes s'allument avec le ski de rando, et s'éteignent en le quittant si c'est lui qui les a allumées
  function rendrePentes() {
    if (!lire(CLE_PENTES_AUTO, false)) return;
    ecrire(CLE_PENTES_AUTO, false);
    if (etat.pentes?.choix() === 'pentes') etat.pentes.choisir('aucune');
  }

  // Plus d'allumage d'office des pentes (3 décembre 2026, « les pentes qui s'activent dès que tu es sur ski de
  // rando ») : l'interrupteur est dans la section Conditions. rendrePentes éteint encore celles allumées avant.
  function demarrer() {
    courant().activer();
  }
  function arreter() {
    courant().desactiver();
    if (pratique === 'skirando') rendrePentes();
  }

  function choisir(id) {
    if (id === pratique) return;
    if (actif) arreter();
    pratique = id;
    ecrire('ski-pratique', id);
    afficher();
    if (actif) demarrer();
  }

  window.addEventListener('montis:demande', (event) => {
    if (actif && DEMANDES_RANDO.includes(event.detail)) choisir('skirando');
  });

  afficher();
  return {
    id: 'ski',
    labelCle: 'ski.titre',
    icone: 'ski',
    panneau,
    activer() {
      actif = true;
      if (DEMANDES_RANDO.some(enAttente)) {
        pratique = 'skirando';
        ecrire('ski-pratique', pratique);
        afficher();
      }
      demarrer();
    },
    desactiver() {
      actif = false;
      arreter();
    },
  };
}
