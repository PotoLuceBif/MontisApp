// Jeu Espace (5 décembre 2026, demande du propriétaire) : deuxième thème des Jeux, à côté de Géographie.
// La Lune : « Où est-ce ? » (toucher le globe lunaire là où se trouve une mer, un cratère, un site d'alunissage)
// et « Quel est ce lieu ? » (un lieu s'allume, quatre noms). Les planètes : « Quelle planète ? » (sa photo, puis
// des indices de plus en plus pointus) et « Ranger » (les toucher dans l'ordre : taille, distance au soleil…).
// Trois niveaux : Découverte, Explorateur, Expert. Pensé d'abord pour le téléphone : un appui pose le repère, un
// bouton valide. Chargé à la première ouverture.
import { Marker } from 'maplibre-gl';
import { creerPanneauCarte } from './panneau-carte.js';
import { creerPinSeul, DECALAGE_PIN } from './pins.js';
import { nomsLieu } from './lune-visite-calcul.js';
import { imagePlanete, chargerTextures } from './planetes-dessin.js';
import {
  DONNEES_PLANETES, LONGUEURS, NIVEAUX, PLANETES_JEU, RANGER, appreciation, choixLieu, distanceLune, lieuxDuJeu,
  mancheRanger, melanger, ordreJuste, pointsOu, pointsRanger, tirerQuestions, cercleLune,
} from './jeu-espace-calcul.js';
import { langue } from './preferences.js';
import { lire, ecrire } from './reglages.js';
import { poser, t, ta, ti, tt } from './i18n.js';
import { formatDistance } from './unites.js';

const MODES = ['ou', 'quel', 'planete', 'ranger'];
const MODES_LUNE = ['ou', 'quel'];
const ICONES = {
  ou: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" class="plein-c"/>',
  quel: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.6 2.3c-.8.4-1.2 1-1.2 1.8v.5"/><circle cx="12" cy="16.6" r=".4" class="plein-c"/>',
  planete: '<circle cx="12" cy="12" r="5.5"/><ellipse cx="12" cy="12" rx="10" ry="3.4" transform="rotate(-18 12 12)"/>',
  ranger: '<circle cx="5" cy="15" r="2"/><circle cx="11.5" cy="13" r="3"/><circle cx="18.5" cy="11" r="4"/><path d="M3 20.5h18"/>',
};
const ICONE_QUITTER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const CHEVRON_BAS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const ICONE_RECOMMENCER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg>';
const COULEURS = { question: '#ff4fd8', juste: '#3ddc97', faux: '#ff5c7a' };
const SOURCE = 'jeu-espace';
const NOMS_LUNE = '/data/lune/noms.json';

let nomsLune = null;
const chargerNomsLune = () => {
  nomsLune ??= fetch(NOMS_LUNE).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))).catch((erreur) => {
    nomsLune = null;
    throw erreur;
  });
  return nomsLune;
};

// Nom d'un lieu de la Lune dans la langue de l'appli, latin à part s'il diffère, et ce qu'il est quand le nom ne
// le dit pas (demande du propriétaire du 5 décembre 2026) : « Copernicus (cratère) », « Alpes lunaires
// (montagnes) » ; les mers, golfes et monts le disent déjà
const SORTES = { AA: 'cratere', MO: 'montagnes', RU: 'falaise', VA: 'vallee' };
const DIT_DEJA = /(^|\s)(mont|monts|mount|mountains|vallée|valley|vallis)(\s|$)/i;
function nomLieu(lieu) {
  if (lieu.sorte === 'site') return { nom: lieu.nom, latin: null, sorte: null };
  const noms = nomsLieu(lieu.latin, langue());
  const sorte = SORTES[lieu.code];
  return { ...noms, sorte: sorte && !DIT_DEJA.test(noms.nom) ? t(`espace-jeu.sorte-${sorte}`) : null };
}
// « Copernicus (cratère) » : pour les choix, les résultats et la liste à revoir
const nomComplet = (lieu) => {
  const { nom, sorte } = nomLieu(lieu);
  return sorte ? `${nom} (${sorte})` : nom;
};
const nomPlanete = (id) => t(`planete.${id}.nom`);

export function creerJeuEspace(map, { fermerMenu = () => {}, ouvrirMenu = () => {} } = {}) {
  const choix = { mode: 'ou', niveau: 'decouverte', theme: 'tout', ...lire('jeux-espace-choix', {}) };
  const records = () => lire('jeux-espace-records', {});
  const cleRecord = () => `${choix.mode}/${choix.niveau}${MODES_LUNE.includes(choix.mode) ? `/${choix.theme}` : ''}`;

  // ---------- Accueil et réglages, dans le menu (mêmes écrans que Géographie) ----------
  const tuile = (mode) => `
    <button type="button" class="jeux-carte jeux-tuile" data-mode="${mode}">
      <span class="jeux-carte-icone espace-carte-${mode}" aria-hidden="true"><svg viewBox="0 0 24 24">${ICONES[mode]}</svg></span>
      <strong ${ti(`espace-jeu.carte-${mode}`)}>${t(`espace-jeu.carte-${mode}`)}</strong>
    </button>`;
  const panneau = document.createElement('div');
  panneau.className = 'jeux espace-jeux';
  panneau.innerHTML = `
    <div class="jeux-accueil">
      <p class="jeux-groupe" ${ti('espace-jeu.groupe-lune')}>${t('espace-jeu.groupe-lune')}</p>
      <div class="jeux-tuiles espace-tuiles">${MODES_LUNE.map(tuile).join('')}</div>
      <p class="jeux-groupe" ${ti('espace-jeu.groupe-planetes')}>${t('espace-jeu.groupe-planetes')}</p>
      <div class="jeux-tuiles espace-tuiles">${['planete', 'ranger'].map(tuile).join('')}</div>
      <p class="note jeux-credits" ${ti('espace-jeu.credits')}>${t('espace-jeu.credits')}</p>
    </div>
    <div class="jeux-options" hidden>
      <button type="button" class="jeux-retour-cartes" ${ta('aria-label', 'jeux.retour-cartes')}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg><strong class="jeux-options-titre"></strong>
      </button>
      <p class="note jeux-aide-mode"></p>
      <div class="jeux-reglage">
        <span class="jeux-legende" ${ti('espace-jeu.niveau')}>${t('espace-jeu.niveau')}</span>
        <div class="segments" data-choix="niveau" role="group" ${ta('aria-label', 'espace-jeu.niveau')}>
          ${NIVEAUX.map((n) => `<button type="button" data-valeur="${n}" ${ti(`espace-jeu.niveau-${n}`)}>${t(`espace-jeu.niveau-${n}`)}</button>`).join('')}
        </div>
        <p class="note espace-niveau-aide"></p>
      </div>
      <div class="jeux-reglage" data-pour="lune">
        <span class="jeux-legende" ${ti('espace-jeu.theme')}>${t('espace-jeu.theme')}</span>
        <div class="segments" data-choix="theme" role="group" ${ta('aria-label', 'espace-jeu.theme')}>
          ${['tout', 'lieux', 'missions'].map((th) => `<button type="button" data-valeur="${th}" ${ti(`espace-jeu.theme-${th}`)}>${t(`espace-jeu.theme-${th}`)}</button>`).join('')}
        </div>
      </div>
      <p class="jeux-record"></p>
      <button type="button" class="jeux-jouer">${tt('jeux.jouer')}</button>
      <p class="note jeux-message" role="status" hidden></p>
    </div>
  `;
  const $ = (s, racine = panneau) => racine.querySelector(s);
  const accueil = $('.jeux-accueil');
  const options = $('.jeux-options');
  const message = $('.jeux-message');

  function majOptions() {
    poser($('.jeux-options-titre'), `espace-jeu.carte-${choix.mode}`);
    poser($('.jeux-aide-mode'), `espace-jeu.aide-${choix.mode}`);
    poser($('.espace-niveau-aide'), `espace-jeu.niveau-${choix.niveau}-${MODES_LUNE.includes(choix.mode) ? 'lune' : 'planetes'}`);
    $('[data-pour="lune"]').hidden = !MODES_LUNE.includes(choix.mode);
    panneau.querySelectorAll('[data-choix]').forEach((groupe) => {
      groupe.querySelectorAll('button').forEach((b) => {
        const actif = b.dataset.valeur === choix[groupe.dataset.choix];
        b.classList.toggle('actif', actif);
        b.setAttribute('aria-pressed', String(actif));
      });
    });
    const record = records()[cleRecord()];
    $('.jeux-record').textContent = record ? t('espace-jeu.record', { points: record.points, max: record.max }) : '';
  }
  panneau.querySelectorAll('.jeux-tuile').forEach((b) => b.addEventListener('click', () => {
    choix.mode = b.dataset.mode;
    ecrire('jeux-espace-choix', choix);
    accueil.hidden = true;
    options.hidden = false;
    message.hidden = true;
    majOptions();
  }));
  $('.jeux-retour-cartes').addEventListener('click', () => {
    options.hidden = true;
    accueil.hidden = false;
  });
  panneau.querySelectorAll('[data-choix]').forEach((groupe) => groupe.addEventListener('click', (event) => {
    const b = event.target.closest('button[data-valeur]');
    if (!b) return;
    choix[groupe.dataset.choix] = b.dataset.valeur;
    ecrire('jeux-espace-choix', choix);
    majOptions();
  }));
  $('.jeux-jouer').addEventListener('click', () => void partie.lancer());

  // ---------- Panneau de la partie, posé sur la carte (et sur la Lune) ----------
  const jeu = creerPanneauCarte({
    cle: 'jeux-espace-panneau-reduit',
    libelle: 'espace-jeu.titre',
    classe: 'bf-outil bf-jeu bf-jeu-espace',
    onFermer: () => partie.quitter(true),
  });
  const barre = document.createElement('div');
  barre.className = 'jeux-barre espace-barre';
  barre.innerHTML = `
    <span class="jeux-barre-compte"></span>
    <span class="espace-barre-points"></span>
    <span class="jeux-barre-milieu"></span>
    <button type="button" class="jeux-reduire jeux-icone" ${ta('aria-label', 'jeux.reduire')} ${ta('title', 'jeux.reduire')}>${CHEVRON_BAS}</button>
    <button type="button" class="jeux-quitter" ${ta('aria-label', 'jeux.quitter-aide')} ${ta('title', 'jeux.quitter-aide')}>${ICONE_QUITTER}<span ${ti('jeux.quitter')}>${t('jeux.quitter')}</span></button>
  `;
  jeu.corps.before(barre);
  $('.jeux-quitter', barre).addEventListener('click', () => partie.quitter(true));
  // Réduit, le panneau laisse toute la Lune ; sa barre le rouvre
  $('.jeux-reduire', barre).addEventListener('click', () => $('.bf-reduire', jeu.element)?.click());

  // ---------- Partie ----------
  const partie = {
    p: null,
    visite: null,
    repere: null,

    async lancer() {
      message.hidden = true;
      const mode = choix.mode;
      const reglage = { ...choix };
      let questions;
      try {
        if (MODES_LUNE.includes(mode)) {
          const lieux = lieuxDuJeu(await chargerNomsLune(), reglage.niveau, reglage.theme);
          questions = tirerQuestions(lieux, reglage.niveau, LONGUEURS[mode]).map((lieu) => ({
            lieu, choix: mode === 'quel' ? choixLieu(lieu, lieux) : null,
          }));
        } else if (mode === 'planete') {
          await chargerTextures().catch(() => {});
          questions = melanger(PLANETES_JEU).map((id) => ({ id, choix: melanger([id, ...melanger(PLANETES_JEU.filter((p) => p !== id)).slice(0, 3)]) }));
        } else {
          await chargerTextures().catch(() => {});
          const { criteres, nombre } = RANGER[reglage.niveau];
          questions = Array.from({ length: LONGUEURS.ranger }, (_, i) => ({ manche: mancheRanger(criteres[i % criteres.length], nombre) }));
          questions = melanger(questions);
        }
      } catch (erreur) {
        console.warn('Jeu Espace :', erreur);
        poser(message, 'espace-jeu.indisponible');
        message.hidden = false;
        return;
      }
      this.p = { mode, reglage, questions, i: 0, points: 0, reponses: [], debut: Date.now() };
      fermerMenu();
      document.body.classList.add('jeu-en-cours');
      window.dispatchEvent(new CustomEvent('montis:plein-ecran', { detail: { actif: true } }));
      if (MODES_LUNE.includes(mode)) await this.allerSurLaLune();
      else this.vueEspace();
      jeu.afficher();
      jeu.agrandir?.();
      this.question();
    },

    // La Lune comme plateau : la visite en mode jeu (sans noms ni panneau), le globe entier à l'écran
    async allerSurLaLune() {
      if (this.visite) return;
      const { visiterLune } = await import('./lune-visite.js');
      this.visite = visiterLune(map, { jeu: { surQuitter: () => this.finLune() } });
      const lune = this.visite.map;
      await new Promise((fin) => (lune.loaded() ? fin() : lune.once('load', fin)));
      // L'arrivée (la Lune grandit) dure un peu moins de 2,5 s : le cadrage de la première question vient après
      await new Promise((fin) => setTimeout(fin, 2500));
      lune.addSource(SOURCE, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      lune.addLayer({ id: `${SOURCE}-zone`, type: 'fill', source: SOURCE, filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': ['get', 'couleur'], 'fill-opacity': 0.22 } });
      lune.addLayer({ id: `${SOURCE}-bord`, type: 'line', source: SOURCE, filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'line-color': ['get', 'couleur'], 'line-width': 2.2 } });
      lune.addLayer({ id: `${SOURCE}-trait`, type: 'line', source: SOURCE, filter: ['==', ['geometry-type'], 'LineString'], layout: { 'line-cap': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 2, 'line-dasharray': [1.5, 1.5], 'line-opacity': 0.85 } });
      lune.addLayer({ id: `${SOURCE}-points`, type: 'circle', source: SOURCE, filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 7, 'circle-color': ['get', 'couleur'], 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 } });
      this.surClicLune = (event) => this.poserRepere(event.lngLat);
      lune.on('click', this.surClicLune);
    },

    // Les planètes se jouent dans le panneau, la Terre recule dans l'espace derrière
    vueEspace() {
      this.vueAvant ??= { center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() };
      map.flyTo({ zoom: 1.3, pitch: 0, bearing: 0, duration: 1800, essential: true });
    },

    dessiner(features) {
      this.visite?.map.getSource(SOURCE)?.setData({ type: 'FeatureCollection', features });
    },

    // Le globe lunaire entier au-dessus du panneau (en bas sur téléphone, à gauche sur ordinateur)
    cadrerLune(centre = [0, 0], zoom = null) {
      const lune = this.visite?.map;
      if (!lune) return;
      const boite = jeu.element.getBoundingClientRect();
      const ecran = lune.getContainer().getBoundingClientRect();
      const telephone = ecran.width < 700;
      const padding = telephone
        ? { top: 70, bottom: Math.max(0, ecran.bottom - boite.top) + 16, left: 12, right: 12 }
        : { top: 40, bottom: 40, left: Math.max(0, boite.right - ecran.left) + 20, right: 40 };
      const largeur = ecran.width - padding.left - padding.right;
      const hauteur = ecran.height - padding.top - padding.bottom;
      const zoomDisque = Math.log2((Math.max(120, Math.min(largeur, hauteur)) * 0.92 * Math.PI) / 512);
      lune.easeTo({ center: centre, zoom: zoom ?? zoomDisque, pitch: 0, bearing: 0, padding, duration: 900 });
    },

    poserRepere(lngLat) {
      const q = this.p?.questions[this.p.i];
      if (!q || this.p.mode !== 'ou' || q.repondue) return;
      if (!this.repere) {
        const pin = creerPinSeul('recherche');
        this.repere = new Marker({ element: pin.element, anchor: 'bottom', offset: DECALAGE_PIN }).setLngLat(lngLat).addTo(this.visite.map);
      } else this.repere.setLngLat(lngLat);
      const valider = $('.espace-valider', jeu.corps);
      if (valider) valider.disabled = false;
      poser($('.espace-aide', jeu.corps), 'espace-jeu.ou-deplacer');
    },

    majBarre() {
      const { i, questions, points } = this.p;
      $('.jeux-barre-compte', barre).textContent = `${Math.min(i + 1, questions.length)}/${questions.length}`;
      jeu.definirResume?.({ nom: t(`espace-jeu.carte-${this.p.mode}`), detail: `${Math.min(i + 1, questions.length)}/${questions.length} · ${t('espace-jeu.points', { n: points })}` });
      $('.espace-barre-points', barre).textContent = t('espace-jeu.points', { n: points });
      poser($('.jeux-barre-milieu', barre), `espace-jeu.carte-${this.p.mode}`);
    },

    question() {
      const { mode, questions, i } = this.p;
      if (i >= questions.length) return this.fin();
      this.majBarre();
      const q = questions[i];
      jeu.element.scrollTop = 0;
      if (mode === 'ou') this.questionOu(q);
      else if (mode === 'quel') this.questionQuel(q);
      else if (mode === 'planete') this.questionPlanete(q);
      else this.questionRanger(q);
    },

    // ----- Lune : où est-ce ? -----
    questionOu(q) {
      this.repere?.remove();
      this.repere = null;
      this.dessiner([]);
      const { nom, latin, sorte } = nomLieu(q.lieu);
      jeu.corps.innerHTML = `
        <p class="jeux-consigne">${t(q.lieu.sorte === 'site' ? 'espace-jeu.ou-site' : 'espace-jeu.ou-lieu')}</p>
        <p class="espace-cible"><strong></strong>${sorte ? '<span class="espace-sorte"></span>' : ''}${latin && latin !== nom ? '<em></em>' : ''}</p>
        ${q.lieu.sorte === 'site' ? `<p class="note espace-date">${t('espace-jeu.site-date', { date: new Date(q.lieu.date).getFullYear() })}</p>` : ''}
        <p class="note espace-aide"></p>
        <button type="button" class="jeux-suivant principal espace-valider" disabled>${t('espace-jeu.valider')}</button>`;
      $('.espace-cible strong', jeu.corps).textContent = nom;
      if (sorte) $('.espace-sorte', jeu.corps).textContent = `(${sorte})`;
      if ($('.espace-cible em', jeu.corps)) $('.espace-cible em', jeu.corps).textContent = latin;
      poser($('.espace-aide', jeu.corps), q.lieu.niveau === 'expert' ? 'espace-jeu.ou-aide-cachee' : 'espace-jeu.ou-aide');
      $('.espace-valider', jeu.corps).addEventListener('click', () => this.repondreOu(q));
      this.cadrerLune();
    },

    repondreOu(q) {
      if (!this.repere || q.repondue) return;
      q.repondue = true;
      const { lng, lat } = this.repere.getLngLat();
      const distance = distanceLune({ lng, lat }, q.lieu);
      const points = pointsOu(distance, q.lieu, this.p.reglage.niveau);
      this.p.points += points;
      this.p.reponses.push({ q, points, distance });
      const couleur = points >= 70 ? COULEURS.juste : COULEURS.faux;
      const lieu = q.lieu;
      this.dessiner([
        ...(lieu.rayon > 0 ? [{ type: 'Feature', properties: { couleur }, geometry: { type: 'Polygon', coordinates: [cercleLune(lieu.lng, lieu.lat, lieu.rayon)] } }] : []),
        { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[lng, lat], [lieu.lng, lieu.lat]] } },
        { type: 'Feature', properties: { couleur }, geometry: { type: 'Point', coordinates: [lieu.lng, lieu.lat] } },
      ]);
      this.majBarre();
      const avis = appreciation(points);
      const { nom } = nomLieu(lieu);
      $('.espace-aide', jeu.corps).remove();
      const valider = $('.espace-valider', jeu.corps);
      valider.insertAdjacentHTML('beforebegin', `
        <div class="espace-resultat ${points >= 70 ? 'juste' : 'faux'}">
          <strong>${t(`espace-jeu.avis-${avis}`)} <span>+${points}</span></strong>
          <span>${points >= 100 ? t('espace-jeu.dedans', { nom }) : t('espace-jeu.ecart', { distance: formatDistance(Math.round(distance) * 1000) })}</span>
        </div>`);
      this.boutonSuivant(valider);
      // On voit d'un coup d'œil l'écart : la caméra recule sur les deux points
      const milieu = [(lng + lieu.lng) / 2, (lat + lieu.lat) / 2];
      const zoom = Math.max(0.6, Math.min(2.6, Math.log2(4000 / Math.max(150, distance))));
      this.cadrerLune(milieu, zoom);
    },

    // ----- Lune : quel est ce lieu ? -----
    questionQuel(q) {
      const lieu = q.lieu;
      this.dessiner([
        ...(lieu.rayon > 0 ? [{ type: 'Feature', properties: { couleur: COULEURS.question }, geometry: { type: 'Polygon', coordinates: [cercleLune(lieu.lng, lieu.lat, lieu.rayon)] } }] : []),
        ...(lieu.rayon > 0 ? [] : [{ type: 'Feature', properties: { couleur: COULEURS.question }, geometry: { type: 'Point', coordinates: [lieu.lng, lieu.lat] } }]),
      ]);
      jeu.corps.innerHTML = `
        <p class="jeux-consigne">${t(lieu.sorte === 'site' ? 'espace-jeu.quel-site' : 'espace-jeu.quel-lieu')}</p>
        <div class="jeux-choix espace-choix"></div>`;
      const boite = $('.espace-choix', jeu.corps);
      q.choix.forEach((c) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = nomComplet(c);
        b.dataset.id = c.id;
        b.addEventListener('click', () => this.repondreChoix(q, c.id === lieu.id, b, boite, lieu.id));
        boite.append(b);
      });
      // Assez près pour voir le lieu, assez loin pour se repérer
      const zoom = lieu.rayon > 0 ? Math.max(1.2, Math.min(3.6, Math.log2(6000 / Math.max(60, lieu.rayon * 2)))) : 2.8;
      this.cadrerLune([lieu.lng, lieu.lat], zoom);
    },

    repondreChoix(q, juste, bouton, boite, bonId) {
      if (q.repondue) return;
      q.repondue = true;
      const points = juste ? 100 : 0;
      this.p.points += points;
      this.p.reponses.push({ q, points });
      boite.querySelectorAll('button').forEach((b) => {
        b.disabled = true;
        if (b.dataset.id === bonId) b.classList.add('juste');
      });
      if (!juste) bouton.classList.add('faux');
      this.majBarre();
      if (this.p.mode === 'quel') {
        const lieu = q.lieu;
        this.dessiner([
          ...(lieu.rayon > 0 ? [{ type: 'Feature', properties: { couleur: juste ? COULEURS.juste : COULEURS.faux }, geometry: { type: 'Polygon', coordinates: [cercleLune(lieu.lng, lieu.lat, lieu.rayon)] } }] : []),
          ...(lieu.rayon > 0 ? [] : [{ type: 'Feature', properties: { couleur: juste ? COULEURS.juste : COULEURS.faux }, geometry: { type: 'Point', coordinates: [lieu.lng, lieu.lat] } }]),
        ]);
        const { nom, latin } = nomLieu(lieu);
        boite.insertAdjacentHTML('afterend', `<div class="espace-resultat ${juste ? 'juste' : 'faux'}"><strong>${t(juste ? 'espace-jeu.bravo' : 'espace-jeu.c-etait', { nom: nomComplet(lieu) })}</strong>${latin && latin !== nom ? `<em>${latin}</em>` : ''}${lieu.sorte === 'site' ? `<span>${t('espace-jeu.site-date', { date: new Date(lieu.date).getFullYear() })}</span>` : ''}</div>`);
      } else {
        const id = q.id;
        boite.insertAdjacentHTML('afterend', `<div class="espace-resultat ${juste ? 'juste' : 'faux'}"><strong>${t(juste ? 'espace-jeu.bravo' : 'espace-jeu.c-etait', { nom: nomPlanete(id) })}</strong><span>${t(`planete.${id}.culture`)}</span></div>`);
        this.montrerPlanete(id);
      }
      const suivant = document.createElement('button');
      boite.parentElement.append(suivant);
      this.boutonSuivant(suivant);
    },

    // ----- Planètes : laquelle ? -----
    questionPlanete(q) {
      const niveau = this.p.reglage.niveau;
      const photo = niveau === 'decouverte';
      jeu.corps.innerHTML = `
        <p class="jeux-consigne">${t(photo ? 'espace-jeu.planete-photo' : 'espace-jeu.planete-indice')}</p>
        <div class="espace-planete"></div>
        ${photo ? '' : `<p class="espace-indice"></p>`}
        <div class="jeux-choix espace-choix"></div>`;
      if (photo) this.montrerPlanete(q.id);
      else $('.espace-indice', jeu.corps).textContent = t(`espace-jeu.indice-${q.id}-${niveau === 'explorateur' ? 2 : 3}`);
      const boite = $('.espace-choix', jeu.corps);
      q.choix.forEach((id) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = nomPlanete(id);
        b.dataset.id = id;
        b.addEventListener('click', () => this.repondreChoix(q, id === q.id, b, boite, q.id));
        boite.append(b);
      });
    },

    montrerPlanete(id) {
      const zone = $('.espace-planete', jeu.corps);
      if (!zone) return;
      const taille = id === 'saturne' ? 200 : 150;
      const image = imagePlanete(id, taille);
      zone.replaceChildren();
      if (image) {
        image.classList.add('espace-planete-image');
        image.style.width = `${taille}px`;
        image.style.height = `${taille}px`;
        zone.append(image);
      } else {
        // Textures pas encore là : un essai un peu plus tard
        chargerTextures().then(() => this.montrerPlanete(id)).catch(() => {});
      }
    },

    // ----- Planètes : ranger -----
    questionRanger(q) {
      const { manche } = q;
      q.ordre = [];
      jeu.corps.innerHTML = `
        <p class="jeux-consigne">${t(`espace-jeu.ranger-${manche.critere}`)}</p>
        <ol class="espace-ordre"></ol>
        <div class="espace-a-ranger"></div>
        <p class="note espace-aide">${t('espace-jeu.ranger-aide')}</p>
        <button type="button" class="jeux-suivant principal espace-valider" disabled>${t('espace-jeu.valider')}</button>`;
      const ordre = $('.espace-ordre', jeu.corps);
      const reserve = $('.espace-a-ranger', jeu.corps);
      const valider = $('.espace-valider', jeu.corps);
      const vignette = (id) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'espace-planete-bouton';
        b.dataset.id = id;
        // Même disque pour toutes : Saturne est dessinée avec ses anneaux, son disque n'en fait que 46 % ; à la
        // même taille d'image, elle paraissait plus petite que Mercure, et trompait le classement par taille
        const cote = id === 'saturne' ? 84 : 46;
        const image = imagePlanete(id, cote);
        if (image) {
          image.classList.add('espace-planete-image');
          image.style.width = `${cote}px`;
          image.style.height = `${cote}px`;
          if (id === 'saturne') image.style.margin = '-19px -16px';
          b.append(image);
        }
        const nom = document.createElement('span');
        nom.textContent = nomPlanete(id);
        b.append(nom);
        return b;
      };
      const majRanger = () => {
        ordre.replaceChildren(...manche.planetes.map((_, k) => {
          const place = document.createElement('li');
          const id = q.ordre[k];
          if (id) {
            const b = vignette(id);
            b.addEventListener('click', () => {
              if (q.repondue) return;
              q.ordre.splice(k, 1);
              majRanger();
            });
            place.append(b);
          } else place.className = 'vide';
          return place;
        }));
        reserve.replaceChildren(...manche.planetes.filter((id) => !q.ordre.includes(id)).map((id) => {
          const b = vignette(id);
          b.addEventListener('click', () => {
            if (q.repondue) return;
            q.ordre.push(id);
            majRanger();
          });
          return b;
        }));
        valider.disabled = q.ordre.length !== manche.planetes.length;
      };
      majRanger();
      valider.addEventListener('click', () => {
        if (q.repondue) return;
        q.repondue = true;
        const points = pointsRanger(manche, q.ordre);
        this.p.points += points;
        this.p.reponses.push({ q, points });
        this.majBarre();
        const juste = ordreJuste(manche);
        const unite = { taille: (v) => `${new Intl.NumberFormat(langue()).format(v)} km`, distance: (v) => t('espace-jeu.ua', { n: new Intl.NumberFormat(langue()).format(v) }), annee: (v) => t('espace-jeu.jours', { n: new Intl.NumberFormat(langue(), { maximumFractionDigits: 0 }).format(v) }), lunes: (v) => String(v), jour: (v) => t('espace-jeu.heures', { n: new Intl.NumberFormat(langue(), { maximumFractionDigits: 1 }).format(v) }) }[manche.critere];
        ordre.querySelectorAll('li').forEach((li, k) => li.classList.add(q.ordre[k] === juste[k] ? 'juste' : 'faux'));
        $('.espace-aide', jeu.corps).remove();
        reserve.remove();
        valider.insertAdjacentHTML('beforebegin', `
          <div class="espace-resultat ${points === 100 ? 'juste' : 'faux'}">
            <strong>${t(points === 100 ? 'espace-jeu.ranger-parfait' : 'espace-jeu.ranger-bon-ordre')} <span>+${points}</span></strong>
            <ol class="espace-ordre-juste">${juste.map((id) => `<li><b>${nomPlanete(id)}</b> ${unite(DONNEES_PLANETES[id][manche.critere])}</li>`).join('')}</ol>
          </div>`);
        this.boutonSuivant(valider);
      });
    },

    // Le bouton du bas devient « Question suivante » (ou « Voir le score » à la dernière)
    boutonSuivant(bouton) {
      const derniere = this.p.i >= this.p.questions.length - 1;
      bouton.className = 'jeux-suivant principal espace-suivant';
      bouton.disabled = false;
      bouton.textContent = t(derniere ? 'espace-jeu.voir-score' : 'espace-jeu.suivante');
      const nouveau = bouton.cloneNode(true);
      bouton.replaceWith(nouveau);
      nouveau.addEventListener('click', () => {
        this.p.i += 1;
        this.question();
      });
      nouveau.focus({ preventScroll: true });
    },

    // ----- Fin de partie -----
    fin() {
      const { points, questions, reponses, mode } = this.p;
      const max = questions.length * 100;
      const tous = records();
      const ancien = tous[cleRecord()];
      const nouveau = !ancien || points > ancien.points;
      if (nouveau) {
        tous[cleRecord()] = { points, max };
        ecrire('jeux-espace-records', tous);
      }
      this.repere?.remove();
      this.repere = null;
      this.dessiner([]);
      const part = points / max;
      const titre = part >= 0.9 ? 'fin-etoile' : part >= 0.6 ? 'fin-bien' : 'fin-courage';
      const manques = reponses.filter((r) => r.points < 70);
      const libelle = (r) => (r.q.lieu ? nomComplet(r.q.lieu) : r.q.id ? nomPlanete(r.q.id) : t(`espace-jeu.critere-${r.q.manche.critere}`));
      $('.jeux-barre-compte', barre).textContent = '';
      poser($('.jeux-barre-milieu', barre), 'jeux.meta-fin');
      jeu.corps.innerHTML = `
        <div class="jeux-score">
          <strong>${points}<small> / ${max}</small></strong>
          <span>${t(`espace-jeu.${titre}`)}</span>
          <p class="${nouveau ? 'jeux-bravo' : 'note'}">${nouveau ? t('jeux.nouveau-record') : t('espace-jeu.record', { points: ancien.points, max: ancien.max })}</p>
        </div>
        <button type="button" class="jeux-rejouer">${ICONE_RECOMMENCER}${t('jeux.recommencer')}</button>
        ${manques.length ? `<p class="jeux-legende">${t('espace-jeu.a-revoir', { n: manques.length })}</p><div class="jeux-manques espace-manques">${manques.map((r) => `<span>${libelle(r)}</span>`).join('')}</div>` : `<p class="jeux-bravo jeux-parfait">${t('jeux.parfait')}</p>`}
        <button type="button" class="jeux-autre">${t('jeux.autre-partie')}</button>`;
      $('.jeux-rejouer', jeu.corps).addEventListener('click', () => {
        choix.mode = mode;
        void this.lancer();
      });
      $('.jeux-autre', jeu.corps).addEventListener('click', () => this.quitter(true));
      if (MODES_LUNE.includes(mode)) this.cadrerLune();
    },

    // La visite de la Lune repart (Quitter, Échap) : la partie s'arrête avec elle
    finLune() {
      this.visite = null;
      this.repere = null;
      if (this.p) this.quitter(true, false);
    },

    quitter(rouvrir = false, avecLune = true) {
      const etaitSurLune = !!this.visite;
      this.p = null;
      jeu.masquer();
      if (avecLune && etaitSurLune) {
        const visite = this.visite;
        this.visite = null;
        visite.map.off('click', this.surClicLune);
        visite.quitter();
      }
      if (this.vueAvant) {
        map.flyTo({ ...this.vueAvant, duration: 1400 });
        this.vueAvant = null;
      }
      document.body.classList.remove('jeu-en-cours');
      window.dispatchEvent(new CustomEvent('montis:plein-ecran', { detail: { actif: false } }));
      if (rouvrir) ouvrirMenu();
    },
  };

  return {
    id: 'espace',
    labelCle: 'jeux.espace',
    icone: 'jeu-espace',
    panneau,
    activer() {
      options.hidden = true;
      accueil.hidden = false;
    },
    desactiver() {
      if (partie.p) partie.quitter();
    },
  };
}
