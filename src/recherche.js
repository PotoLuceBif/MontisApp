import * as maplibregl from 'maplibre-gl';
import { lire, ecrire } from './reglages.js';
import { obtenirBarre } from './barre-haut.js';
import { DECALAGE_PIN, creerPinSeul } from './pins.js';
import { t, ta, poser } from './i18n.js';
import { langue } from './preferences.js';
import { requete as requeteReseau, messageErreur } from './requete.js';
import {
  normaliser, trierResultats, ajouterRecent, retirerRecent, recentsCorrespondants,
  fusionnerAvecRecents, lireCoordonnees, planetesCorrespondantes,
} from './recherche-calcul.js';

const URL_PHOTON = 'https://photon.komoot.io/api/';
const DELAI_FRAPPE = 300; // attend la fin de la frappe avant d'interroger le service
const NB_RESULTATS_AFFICHES = 12;
const NB_RESULTATS_RECHERCHE = 30;
const CLE_RECENTS = 'recherches-recentes';

const ICONE_LOUPE =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
const ICONE_CROIX =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const ICONE_HORLOGE =
  '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';

// Les recherches récentes d'avant cette version n'ont qu'un sous-titre déjà écrit
const sousTitre = (r) =>
  r.type ? [t(`rech.type.${r.type}`), r.lieux].filter(Boolean).join(' · ') : r.sous ?? '';

const resultatGps = ({ lat, lng }) => ({
  nom: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
  type: 'gps',
  lieux: '',
  icone: '🎯',
  lng,
  lat,
  zoom: 14,
  bounds: null,
  cle: 'gps',
});

// Planètes du système solaire, en tête de liste : les choisir mène à la vue de l'espace (lune-bulle.js)
const resultatsPlanetes = (q) => planetesCorrespondantes(q).map((id) => ({
  nom: t(`planete.${id}.nom`), type: 'planete', lieux: '', icone: '', planete: id, cle: `planete:${id}`,
}));

export function initRecherche(map) {
  const racine = document.createElement('div');
  racine.id = 'recherche';
  racine.innerHTML = `
    <div class="rech-champ">
      <button type="button" class="rech-loupe" ${ta('aria-label', 'rech.rechercher')}>${ICONE_LOUPE}</button>
      <input type="text" id="rech-saisie" ${ta('placeholder', 'rech.rechercher')}
        autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search"
        role="combobox" aria-expanded="false" aria-controls="rech-liste" aria-autocomplete="list">
      <span class="rech-attente" hidden></span>
      <button type="button" class="rech-effacer" ${ta('aria-label', 'rech.effacer')} hidden>${ICONE_CROIX}</button>
    </div>
    <div class="rech-liste" id="rech-liste" role="listbox" hidden></div>
  `;
  obtenirBarre().appendChild(racine);

  const saisie = racine.querySelector('#rech-saisie');
  const loupe = racine.querySelector('.rech-loupe');
  const effacer = racine.querySelector('.rech-effacer');
  const attente = racine.querySelector('.rech-attente');
  const liste = racine.querySelector('#rech-liste');

  const mobile = () => window.matchMedia('(max-width: 640px)').matches;

  let resultats = [];
  let listeService = false; // la liste montre des résultats du service
  let actif = -1;
  let requeteAffichee = '';
  let repere = null;
  let minuteur = null;
  let controleur = null;

  // ---------- Liste déroulante ----------
  function fermerListe() {
    liste.hidden = true;
    saisie.setAttribute('aria-expanded', 'false');
    saisie.removeAttribute('aria-activedescendant');
    actif = -1;
  }

  function ouvrirListe() {
    liste.hidden = false;
    saisie.setAttribute('aria-expanded', 'true');
  }

  function surligner(i) {
    liste.querySelectorAll('.rech-item').forEach((el, n) => el.classList.toggle('actif', n === i));
    actif = i;
    const el = liste.querySelector(`#rech-opt-${i}`);
    if (el) {
      saisie.setAttribute('aria-activedescendant', el.id);
      el.scrollIntoView({ block: 'nearest' });
    }
  }

  function creerLigne(r, i) {
    const ligne = document.createElement('div');
    ligne.className = 'rech-item';
    ligne.id = `rech-opt-${i}`;
    ligne.setAttribute('role', 'option');

    const icone = document.createElement('span');
    icone.className = 'rech-icone';
    icone.textContent = r.icone;
    if (r.planete) {
      icone.classList.add('rech-icone-planete');
      import('./planetes-dessin.js').then(async ({ chargerTextures, imagePlanete }) => {
        await chargerTextures();
        // L'image est gardée en cache par planetes-dessin.js : chaque ligne a sa copie
        const source = imagePlanete(r.planete, 28);
        if (!source) return;
        const toile = document.createElement('canvas');
        toile.width = source.width;
        toile.height = source.height;
        toile.getContext('2d').drawImage(source, 0, 0);
        icone.replaceChildren(toile);
      }).catch(() => {}); // sans textures (hors ligne au premier essai) : l'icône reste vide
    }

    const textes = document.createElement('div');
    textes.className = 'rech-textes';
    const nom = document.createElement('div');
    nom.className = 'rech-nom';
    nom.textContent = r.nom;
    const sous = document.createElement('div');
    sous.className = 'rech-sous';
    sous.textContent = sousTitre(r);
    textes.append(nom, sous);

    ligne.append(icone, textes);
    if (r.recent) {
      ligne.classList.add('rech-recent');
      const marque = document.createElement('span');
      marque.className = 'rech-marque-recent';
      marque.innerHTML = ICONE_HORLOGE;
      icone.appendChild(marque);
      const boutonOublier = document.createElement('button');
      boutonOublier.type = 'button';
      boutonOublier.className = 'rech-oublier';
      boutonOublier.setAttribute('aria-label', t('rech.oublier', { nom: r.nom }));
      boutonOublier.innerHTML = ICONE_CROIX;
      boutonOublier.addEventListener('click', (e) => {
        e.stopPropagation();
        oublier(r);
      });
      ligne.appendChild(boutonOublier);
    }
    ligne.addEventListener('click', () => choisir(r));
    ligne.addEventListener('mousemove', () => {
      if (actif !== i) surligner(i);
    });
    return ligne;
  }

  function creerCredit() {
    const credit = document.createElement('div');
    credit.className = 'rech-credit';
    poser(credit, 'rech.credit');
    return credit;
  }

  function dessiner(items, { titre, action, credit } = {}) {
    resultats = items;
    listeService = !!credit;
    actif = -1;
    liste.replaceChildren();

    if (titre) {
      const entete = document.createElement('div');
      entete.className = 'rech-titre';
      const libelle = document.createElement('span');
      poser(libelle, titre);
      entete.appendChild(libelle);
      if (action) {
        const bouton = document.createElement('button');
        bouton.type = 'button';
        poser(bouton, action.libelle);
        bouton.addEventListener('click', action.fn);
        entete.appendChild(bouton);
      }
      liste.appendChild(entete);
    }

    items.forEach((r, i) => liste.appendChild(creerLigne(r, i)));
    if (credit) liste.appendChild(creerCredit());
    ouvrirListe();
  }

  function afficherMessage(texte) {
    resultats = [];
    listeService = false;
    actif = -1;
    liste.replaceChildren();
    const m = document.createElement('div');
    m.className = 'rech-message';
    m.textContent = texte;
    liste.append(m, creerCredit());
    ouvrirListe();
  }

  // ---------- Recherches récentes ----------
  const lireRecents = () => {
    const r = lire(CLE_RECENTS, []);
    return Array.isArray(r) ? r : [];
  };

  function memoriser(r) {
    ecrire(CLE_RECENTS, ajouterRecent(lireRecents(), r));
  }

  // Oublie une recherche récente : elle quitte la liste, ou y reste comme simple résultat du service
  function oublier(r) {
    ecrire(CLE_RECENTS, retirerRecent(lireRecents(), r));
    if (!saisie.value.trim()) {
      afficherRecents();
      return;
    }
    const memeLieu = (x) => x.cle === r.cle && x.nom === r.nom;
    const items = listeService
      ? resultats.map((x) => (memeLieu(x) ? { ...x, recent: false } : x))
      : resultats.filter((x) => !memeLieu(x));
    if (items.length) dessiner(items, { credit: listeService });
    else fermerListe();
  }

  // Pendant la frappe, les dernières recherches qui correspondent s'affichent tout de suite ;
  // des résultats du service déjà affichés restent jusqu'aux suivants
  function afficherRecentsCorrespondants(q) {
    if (listeService && !liste.hidden) return;
    const items = [...resultatsPlanetes(q), ...recentsCorrespondants(lireRecents(), q).map((r) => ({ ...r, recent: true }))];
    if (items.length) dessiner(items);
    else fermerListe();
  }

  function afficherRecents() {
    const recents = lireRecents().map((r) => ({ ...r, recent: true }));
    if (!recents.length) {
      fermerListe();
      return;
    }
    dessiner(recents, {
      titre: 'rech.recentes',
      action: {
        libelle: 'rech.tout-effacer',
        fn: () => {
          ecrire(CLE_RECENTS, []);
          fermerListe();
        },
      },
    });
  }

  // ---------- Appel au service de recherche ----------
  async function chercher(q) {
    if (controleur) controleur.abort();
    controleur = new AbortController();
    attente.hidden = false;

    const c = map.getCenter();
    const url =
      `${URL_PHOTON}?q=${encodeURIComponent(q)}&limit=${NB_RESULTATS_RECHERCHE}&lang=${langue()}` +
      `&lat=${c.lat.toFixed(3)}&lon=${c.lng.toFixed(3)}`;

    try {
      const rep = await requeteReseau(url, { signal: controleur.signal });
      if (!rep.ok) throw new Error(`HTTP ${rep.status}`);
      const donnees = await rep.json();

      const items = trierResultats(
        (donnees.features || [])
          .filter((f) => f.geometry && f.geometry.coordinates)
          .map((f) => normaliser(f, t('rech.sans-nom'))),
        { q, centre: { lng: c.lng, lat: c.lat } }
      );
      const liste = [...resultatsPlanetes(q), ...fusionnerAvecRecents(items, lireRecents(), q)];

      attente.hidden = true;
      requeteAffichee = q;
      if (liste.length) dessiner(liste.slice(0, NB_RESULTATS_AFFICHES), { credit: true });
      else afficherMessage(t('rech.aucun', { q }));
    } catch (e) {
      if (e.name === 'AbortError') return;
      attente.hidden = true;
      // Les récentes qui correspondent restent proposées sans réseau
      const recents = [...resultatsPlanetes(q), ...recentsCorrespondants(lireRecents(), q).map((r) => ({ ...r, recent: true }))];
      if (recents.length) dessiner(recents);
      else afficherMessage(t('meteo.recherche-erreur', { message: messageErreur(e) }));
      console.warn('Recherche :', e);
    }
  }

  // ---------- Repère sur la carte ----------
  function creerContenuPopup(r) {
    const boite = document.createElement('div');
    boite.className = 'rech-popup';

    const nom = document.createElement('strong');
    nom.textContent = r.nom;
    const sous = document.createElement('div');
    sous.className = 'rech-popup-sous';
    sous.textContent = sousTitre(r);
    const coord = document.createElement('div');
    coord.className = 'rech-popup-coord';
    const texteCoord = `${r.lat.toFixed(5)}, ${r.lng.toFixed(5)}`;
    coord.textContent = texteCoord;

    const actions = document.createElement('div');
    actions.className = 'rech-popup-actions';
    const copier = document.createElement('button');
    copier.type = 'button';
    poser(copier, 'lieu.copier');
    copier.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(texteCoord);
        poser(copier, 'lieu.copie');
      } catch (e) {
        poser(copier, 'lieu.indisponible');
      }
      setTimeout(() => (poser(copier, 'lieu.copier')), 1500);
    });
    // Pas de bouton « Retirer » : un appui sur la carte à côté enlève le repère
    actions.append(copier);

    boite.append(nom, sous, coord, actions);
    return boite;
  }

  function retirerRepere() {
    if (repere) {
      repere.remove();
      repere = null;
    }
  }

  function poserRepere(r) {
    retirerRepere();
    const pin = creerPinSeul('recherche');
    pin.element.classList.add('rech-repere');
    const popup = new maplibregl.Popup({ offset: 34, closeButton: false, maxWidth: '260px' }).setDOMContent(
      creerContenuPopup(r)
    );
    // Sélectionné tant que sa fiche est ouverte
    popup.on('open', () => pin.changerEtat('selected'));
    popup.on('close', () => pin.changerEtat());
    repere = new maplibregl.Marker({ element: pin.element, anchor: 'bottom', offset: DECALAGE_PIN })
      .setLngLat([r.lng, r.lat])
      .setPopup(popup)
      .addTo(map);
    repere.togglePopup();
  }

  // Un appui sur la carte à côté du repère l'enlève (le pin lui-même ouvre ou ferme sa bulle) ;
  // se déplacer ou zoomer le laisse en place (demande du propriétaire du 16 novembre 2026)
  map.on('click', () => {
    if (repere) effacerTout();
  });

  function aller(r) {
    if (r.bounds) {
      map.fitBounds(r.bounds, { padding: 60, maxZoom: 14, duration: 1800 });
    } else {
      map.flyTo({ center: [r.lng, r.lat], zoom: r.zoom ?? 13, duration: 1800, essential: true });
    }
  }

  // ---------- Actions ----------
  function majEffacer() {
    effacer.hidden = !(saisie.value || repere);
    // Sur téléphone, la barre repliée garde le nom du lieu et sa croix tant que le repère est là
    racine.classList.toggle('avec-repere', !!repere);
  }

  // Sur téléphone, la barre se replie dès qu'on la quitte, sauf saisie en cours sans lieu choisi
  const replier = () => {
    if (mobile() && (!saisie.value || repere)) racine.classList.remove('ouverte');
  };

  function choisir(r) {
    clearTimeout(minuteur);
    if (controleur) controleur.abort();
    attente.hidden = true;
    fermerListe();

    saisie.value = r.nom;
    if (r.planete) {
      // Ni repère ni récente : on part dans l'espace, la planète derrière la Terre
      retirerRepere();
      window.dispatchEvent(new CustomEvent('montis:montrer-planete', { detail: { id: r.planete } }));
      majEffacer();
      saisie.blur();
      if (mobile()) racine.classList.remove('ouverte');
      return;
    }
    memoriser(r);
    poserRepere(r);
    aller(r);
    majEffacer();

    saisie.blur();
    if (mobile()) racine.classList.remove('ouverte');
  }

  function effacerTout() {
    clearTimeout(minuteur);
    if (controleur) controleur.abort();
    attente.hidden = true;
    retirerRepere();
    saisie.value = '';
    majEffacer();
    fermerListe();
  }

  // ---------- Événements ----------
  saisie.addEventListener('input', () => {
    clearTimeout(minuteur);
    const q = saisie.value.trim();
    majEffacer();

    if (!q) {
      if (controleur) controleur.abort();
      attente.hidden = true;
      afficherRecents();
      return;
    }

    const gps = lireCoordonnees(q);
    if (gps) {
      if (controleur) controleur.abort();
      attente.hidden = true;
      requeteAffichee = q;
      dessiner([resultatGps(gps)]);
      return;
    }

    afficherRecentsCorrespondants(q);
    if (q.length < 2) return;
    minuteur = setTimeout(() => chercher(q), DELAI_FRAPPE);
  });

  saisie.addEventListener('focus', () => {
    if (mobile()) racine.classList.add('ouverte');
    if (!saisie.value.trim()) afficherRecents();
    else if (resultats.length) ouvrirListe();
  });

  saisie.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (liste.hidden || !resultats.length) return;
      e.preventDefault();
      const n = resultats.length;
      surligner(e.key === 'ArrowDown' ? (actif + 1) % n : (actif - 1 + n) % n);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const q = saisie.value.trim();
      if (actif >= 0 && resultats[actif] && !liste.hidden) {
        choisir(resultats[actif]);
      } else if (!q) {
        return;
      } else if (resultats.length && requeteAffichee === q) {
        choisir(resultats[0]);
      } else if (q.length >= 2) {
        clearTimeout(minuteur);
        chercher(q);
      }
    } else if (e.key === 'Escape') {
      if (!liste.hidden) fermerListe();
      else saisie.blur();
    }
  });

  saisie.addEventListener('blur', () => {
    setTimeout(() => {
      if (!racine.contains(document.activeElement)) replier();
    }, 150);
  });

  loupe.addEventListener('click', () => {
    if (mobile()) racine.classList.add('ouverte');
    saisie.focus();
  });

  effacer.addEventListener('click', () => {
    // Barre repliée sur téléphone : la croix retire le lieu sans ouvrir le clavier
    const replie = mobile() && !racine.classList.contains('ouverte');
    effacerTout();
    if (replie) saisie.blur();
    else saisie.focus();
  });

  // Le clic dans la liste ne doit pas retirer le focus de la saisie
  liste.addEventListener('mousedown', (e) => e.preventDefault());

  // Clic en dehors : on ferme la liste
  document.addEventListener('pointerdown', (e) => {
    if (!racine.contains(e.target)) {
      fermerListe();
      replier();
    }
  });

  // Raccourci : « / » place le curseur dans la barre
  document.addEventListener('keydown', (e) => {
    const cible = e.target;
    const enSaisie = cible instanceof HTMLElement && (cible.tagName === 'INPUT' || cible.tagName === 'TEXTAREA' || cible.isContentEditable);
    if (e.key === '/' && !enSaisie) {
      e.preventDefault();
      loupe.click();
    }
  });
}