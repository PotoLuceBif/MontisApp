// La Lune et le soleil se touchent (lot 4.10, demandes du propriétaire du 16 novembre 2026) : dans le ciel du
// globe au dézoom (ciel.js) et dans le ciel en 3D (soleil-ciel.js, événement `montis:astre-touche`). Une petite
// bulle propose, pour la Lune, « Informations » (Soleil et Lune › Lune) et « Visiter la Lune » ; pour le
// soleil, « Informations » (Soleil et Lune › Soleil), sans visite.
import { ouvrirSoleilLune } from './soleil-lune.js';
import { poser, surLangue, t } from './i18n.js';
import { svgLune } from './lune-dessin.js';
import { getMoonPosition } from 'suncalc';
import { opaciteCiel, tempsSideral } from './ciel-calcul.js';
import { placerSoleil, projeterSoleil } from './soleil-ciel-calcul.js';
import { instantEspace } from './heure-espace.js';
import { formatTemp, nombre } from './unites.js';
import { ecrire, lire } from './reglages.js';

const MILLIONS_KM_PAR_UA = 149.6;

const MARGE = 14; // px autour du disque : les astres sont petits, le doigt ne l'est pas

export const visiterLaLune = (map, options) => import('./lune-visite.js').then((m) => m.visiterLune(map, options));

export function initBulleLune(map, ciel) {
  if (import.meta.env.DEV) window.cielMontis = ciel; // captures : position des astres à toucher
  const bulle = document.createElement('div');
  bulle.className = 'lune-bulle';
  bulle.hidden = true;
  bulle.innerHTML = `
    <button type="button" data-action="infos"><span data-i18n="lune-visite.informations"></span></button>
    <button type="button" data-action="visiter" class="principal"><span data-i18n="lune-visite.visiter"></span></button>
    <div class="lune-bulle-galaxie" hidden>
      <span class="lune-bulle-planete" hidden></span>
      <strong data-cle="nom"></strong>
      <span class="lune-bulle-type" data-cle="type"></span>
      <dl>
        <div><dt data-i18n="galaxie.distance"></dt><dd data-cle="distance"></dd></div>
        <div><dt data-i18n="galaxie.taille"></dt><dd data-cle="taille"></dd></div>
        <div data-planete><dt data-i18n="planete.jour"></dt><dd data-chiffre="jour"></dd></div>
        <div data-planete><dt data-i18n="planete.annee"></dt><dd data-chiffre="annee"></dd></div>
        <div data-planete><dt data-i18n="planete.lunes"></dt><dd data-chiffre="lunes"></dd></div>
        <div data-planete><dt data-i18n="planete.temperature"></dt><dd data-chiffre="temperature"></dd></div>
      </dl>
      <div class="lune-bulle-nuit" data-planete>
        <button type="button" class="lune-bulle-verifier"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3.5 13.5 12-6 2 4-12 6Z"/><path d="m15.5 7.5 3-1.5 2 4-3 1.5"/><path d="M9.5 15.5 7 21M11 15l3 6"/></svg><span data-i18n="planete.verifier"></span></button>
        <p class="lune-bulle-soir"></p>
        <p class="lune-bulle-depuis"><span></span> · <button type="button" class="lien" data-i18n="planete.changer-lieu"></button></p>
        <div class="lune-bulle-lieu" hidden></div>
      </div>
      <p data-cle="culture"></p>
      <p class="lune-bulle-missions" data-planete><strong data-i18n="planete.missions"></strong> <span></span></p>
      <small data-i18n="galaxie.agrandie"></small>
    </div>
  `;
  bulle.querySelectorAll('[data-i18n]').forEach((el) => poser(el, el.dataset.i18n));
  document.body.append(bulle);
  let astre = 'lune';

  const fermer = () => { bulle.hidden = true; };
  // Galaxies (demande du propriétaire du 23 novembre 2026) : une fiche courte à la place des boutons
  const galaxie = bulle.querySelector('.lune-bulle-galaxie');
  // Planètes (29 novembre 2026) : même fiche, avec la planète dessinée en grand et sa distance du moment
  const imagePlanete = bulle.querySelector('.lune-bulle-planete');
  function remplirPlanete(planete) {
    const { id, distance } = planete;
    galaxie.querySelectorAll('[data-cle]').forEach((el) => {
      if (el.dataset.cle !== 'distance') poser(el, `planete.${id}.${el.dataset.cle}`);
      else if (distance * MILLIONS_KM_PAR_UA < 1000) poser(el, 'planete.distance', { n: nombre(distance * MILLIONS_KM_PAR_UA, distance < 3 ? 1 : 0) });
      else {
        // Au-delà de Jupiter : « 1,3 milliard de km » plutôt que « 1 328 millions »
        const milliards = (distance * MILLIONS_KM_PAR_UA) / 1000;
        poser(el, milliards < 2 ? 'planete.distance-milliard' : 'planete.distance-milliards', { n: nombre(milliards, 1) });
      }
    });
    remplirChiffres(id);
    // Photo de la planète : Saturne plus grande, ses anneaux prennent la largeur (le disque n'en fait que 42 %)
    const taille = id === 'saturne' ? 132 : 88;
    imagePlanete.replaceChildren();
    // Images pas encore chargées (première ouverture, téléphone lent) : la photo arrive dès qu'elles sont là ; avant,
    // la bulle restait sans photo
    let essais = 0;
    const poserPhoto = () => {
      // La bulle s'affiche juste après ce premier essai : refermée ensuite, on arrête
      if (astre !== `planete:${id}` || (essais > 0 && bulle.hidden)) return;
      const source = ciel?.imagePlanete(id, taille);
      if (!source) {
        if ((essais += 1) < 40) setTimeout(poserPhoto, 250);
        return;
      }
      const toile = document.createElement('canvas');
      toile.width = source.width;
      toile.height = source.height;
      toile.style.width = toile.style.height = `${taille}px`;
      toile.getContext('2d').drawImage(source, 0, 0);
      imagePlanete.replaceChildren(toile);
    };
    poserPhoto();
  }
  // Chiffres de la planète, ses missions et ses heures de visibilité cette nuit (Espace, lot 1, 2 décembre 2026)
  const heureCourte = (date) => `${date.getHours()}h${String(date.getMinutes()).padStart(2, '0')}`;
  function dureeJour(heures) {
    if (heures < 48) return t('planete.heures', { h: Math.floor(heures), m: String(Math.round((heures % 1) * 60)).padStart(2, '0') });
    return t('planete.jours', { n: nombre(heures / 24, 0) });
  }
  const dureeAnnee = (jours) => (jours < 1000 ? t('planete.jours', { n: nombre(jours, 0) }) : t('planete.ans', { n: nombre(jours / 365.25, jours < 20000 ? 1 : 0) }));
  const verifier = galaxie.querySelector('.lune-bulle-verifier');
  const depuis = galaxie.querySelector('.lune-bulle-depuis');
  const choixLieu = galaxie.querySelector('.lune-bulle-lieu');
  function choisirLieu() {
    const id = astre.slice('planete:'.length);
    verifier.hidden = true;
    depuis.hidden = true;
    galaxie.querySelector('.lune-bulle-soir').textContent = '';
    import('./planete-lieu.js').then(({ ouvrirChoixLieu }) => ouvrirChoixLieu(choixLieu, {
      centre: map.getCenter(),
      surChoix: (lieu) => {
        ecrire('espace-lieu', lieu);
        choixLieu.hidden = true;
        choixLieu.replaceChildren();
        if (astre === `planete:${id}`) remplirChiffres(id);
      },
    })).catch((e) => console.warn('Espace :', e));
  }
  verifier.addEventListener('click', choisirLieu);
  depuis.querySelector('button').addEventListener('click', choisirLieu);
  function remplirChiffres(id) {
    galaxie.querySelector('.lune-bulle-missions span').textContent = t(`planete.${id}.missions`);
    const soir = galaxie.querySelector('.lune-bulle-soir');
    soir.textContent = '';
    import('./planetes-calcul.js').then(({ FICHES, visibiliteNuit, cardinalDe }) => {
      if (!astre.endsWith(id)) return;
      const f = FICHES[id];
      const chiffre = (cle, texte) => { galaxie.querySelector(`[data-chiffre="${cle}"]`).textContent = texte; };
      chiffre('jour', dureeJour(f.jour));
      chiffre('annee', dureeAnnee(f.annee));
      chiffre('lunes', f.lunes ? nombre(f.lunes) : t('planete.aucune-lune'));
      chiffre('temperature', Array.isArray(f.temperature) ? `${formatTemp(f.temperature[0])} … ${formatTemp(f.temperature[1])}` : formatTemp(f.temperature));
      // Vu du lieu choisi (« Vérifier » : ta position ou une ville cherchée), demande du propriétaire du 3 décembre 2026
      const lieu = lire('espace-lieu', null);
      const choisi = Boolean(lieu?.nom && Number.isFinite(lieu.lat) && Number.isFinite(lieu.lng));
      verifier.hidden = choisi || !choixLieu.hidden;
      depuis.hidden = !choisi || !choixLieu.hidden;
      if (!choisi) return;
      poser(depuis.querySelector('span'), 'planete.depuis', { lieu: lieu.nom });
      const v = visibiliteNuit(id, new Date(), lieu.lat, lieu.lng);
      const instrument = id === 'uranus' ? ` ${t('planete.aux-jumelles')}` : id === 'neptune' ? ` ${t('planete.au-telescope')}` : '';
      soir.textContent = v
        ? t(v.maintenant ? 'planete.visible-maintenant' : 'planete.visible-nuit', {
          debut: heureCourte(v.debut), fin: heureCourte(v.fin), heure: heureCourte(v.maximum.instant),
          hauteur: nombre(v.maximum.hauteur), direction: t(`cardinal.${cardinalDe(v.maximum.azimut)}`),
        }) + instrument
        : t('planete.pas-visible');
    }).catch(() => {});
  }

  // Chiffres, missions et visibilité écrits à l'ouverture : réécrits si la langue change, bulle ouverte
  surLangue(() => {
    if (!bulle.hidden && astre.startsWith('planete:') && choixLieu.hidden) remplirChiffres(astre.slice('planete:'.length));
  });

  function ouvrir(x, y, quoi, planete = null) {
    astre = quoi;
    const estPlanete = quoi.startsWith('planete:');
    const estGalaxie = quoi.startsWith('galaxie:') || estPlanete;
    imagePlanete.hidden = !estPlanete;
    galaxie.querySelectorAll('[data-planete]').forEach((el) => { el.hidden = !estPlanete; });
    bulle.classList.toggle('soleil', quoi === 'soleil');
    bulle.classList.toggle('galaxie', estGalaxie);
    bulle.querySelector('[data-action="infos"]').hidden = estGalaxie;
    bulle.querySelector('[data-action="visiter"]').hidden = quoi !== 'lune';
    galaxie.hidden = !estGalaxie;
    choixLieu.hidden = true;
    choixLieu.replaceChildren();
    if (estPlanete) remplirPlanete(planete);
    else if (estGalaxie) {
      const id = quoi.slice('galaxie:'.length);
      galaxie.querySelectorAll('[data-cle]').forEach((el) => poser(el, `galaxie.${id}.${el.dataset.cle}`));
    }
    const cadre = map.getContainer().getBoundingClientRect();
    bulle.hidden = false;
    const largeur = bulle.offsetWidth;
    const gauche = Math.min(window.innerWidth - largeur - 8, Math.max(8, cadre.left + x - largeur / 2));
    // Sous l'astre, sauf s'il est trop bas
    const sous = cadre.top + y + 22;
    const haut = sous + bulle.offsetHeight > window.innerHeight - 8 ? cadre.top + y - 22 - bulle.offsetHeight : sous;
    bulle.style.left = `${gauche}px`;
    bulle.style.top = `${Math.max(8, haut)}px`;
  }

  bulle.addEventListener('click', (event) => {
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (!action) return;
    fermer();
    if (action === 'infos') ouvrirSoleilLune(astre === 'soleil' ? 'ombres' : 'lune', astre === 'soleil' ? 'soleil' : 'lune');
    else visiterLaLune(map);
  });

  // Au dézoom : un appui sur un astre du ciel, si le globe ne le cache pas à cet endroit
  map.on('click', (event) => {
    const { x, y } = event.point;
    const proche = (point) => point && Math.hypot(x - point.x, y - point.y) <= point.rayon + MARGE;
    const lune = ciel?.pointLune();
    const soleil = ciel?.pointSoleil();
    const planete = ciel?.planeteEn(x, y, MARGE);
    const idGalaxie = ciel?.galaxieEn(x, y, MARGE);
    const quoi = proche(lune) ? 'lune' : proche(soleil) ? 'soleil' : planete ? `planete:${planete.id}` : idGalaxie ? `galaxie:${idGalaxie}` : null;
    if (!quoi) {
      fermer();
      return;
    }
    // Hors du globe, MapLibre ramène le point sur son bord : le chemin aller-retour ne retombe pas au même pixel
    const retour = map.project(map.unproject(event.point));
    if (Math.hypot(retour.x - x, retour.y - y) < 3) {
      fermer();
      return;
    }
    // Une galaxie peut couvrir une partie du ciel : la bulle s'ouvre sous le doigt
    const point = quoi === 'lune' ? lune : quoi === 'soleil' ? soleil : planete ?? { x, y };
    // Après le clic : le menu ferme ses panneaux au même clic (menu.js)
    setTimeout(() => ouvrir(point.x, point.y, quoi, planete));
  });
  window.addEventListener('montis:astre-touche', ({ detail }) => setTimeout(() => ouvrir(detail.x, detail.y, detail.astre)));
  map.on('movestart', (event) => { if (event.originalEvent) fermer(); });

  // Un astre choisi dans la recherche (planète, 1er décembre 2026) ou dans la bande « Dans l'espace » (soleil, Lune,
  // planètes, galaxies ; 2 décembre 2026) : vol vers la vue de l'espace, nord en haut, l'astre au-dessus de la Terre,
  // puis sa bulle s'ouvre pour dire que c'est bien lui. `astre` : 'soleil', 'lune', 'planete:<id>', 'galaxie:<id>'
  const pointAstre = (astre) => {
    if (astre === 'lune') return ciel?.pointLune();
    if (astre === 'soleil') return ciel?.pointSoleil();
    const [genre, id] = astre.split(':');
    return (genre === 'planete' ? ciel?.planetes() : ciel?.galaxies())?.find((p) => p.id === id) ?? null;
  };
  async function sousAstre(astre, date) {
    const [genre, id] = astre.split(':');
    const vue = await import('./terre-vue-calcul.js');
    if (astre === 'lune') return { point: vue.pointSousLune(date), ecart: 15 };
    if (astre === 'soleil') return { point: vue.soleilSurTerre(date), ecart: 12 };
    if (genre === 'planete') return { point: (await import('./planetes-calcul.js')).pointSousPlanete(id, date), ecart: 12 };
    // Galaxie : point de la Terre qui l'a au zénith, comme pour une étoile
    const { GALAXIES } = await import('./galaxies-calcul.js');
    const { ra, dec } = GALAXIES.find((g) => g.id === id);
    return { point: { lat: dec, lng: ((((ra - tempsSideral(date)) % 360) + 540) % 360) - 180 }, ecart: 12 };
  }
  async function montrerAstre(astre) {
    fermer();
    const [{ point, ecart }, { vueLuneAuNord }] = await Promise.all([sousAstre(astre, new Date(instantEspace())), import('./terre-vue-calcul.js')]);
    const vue = vueLuneAuNord(point, ecart);
    map.flyTo({ center: [vue.lng, vue.lat], zoom: Math.min(map.getZoom(), 1.4), bearing: 0, pitch: 0, duration: 3000, essential: true });
    map.once('moveend', (event) => {
      if (event.originalEvent) return;
      // Le ciel se redessine aux images suivantes (lentes sur un petit téléphone) : on le guette six secondes (deux ne
      // suffisaient pas à un appareil lent, ni au Chromium sans écran des captures)
      let essais = 0;
      const chercher = () => {
        const ecran = pointAstre(astre);
        if (ecran) ouvrir(ecran.x, ecran.y, astre, astre.startsWith('planete:') ? ciel.planeteEn(ecran.x, ecran.y, 0) : null);
        else if ((essais += 1) < 30) setTimeout(chercher, 200);
      };
      setTimeout(chercher, 250);
    });
  }
  window.addEventListener('montis:montrer-astre', ({ detail: { astre } }) => { montrerAstre(astre).catch((e) => console.warn('Espace :', e)); });
  window.addEventListener('montis:montrer-planete', ({ detail: { id } }) => { montrerAstre(`planete:${id}`).catch((e) => console.warn('Espace :', e)); });

  // ---------- Flèche de la Lune en mode espace (demande du propriétaire du 16 novembre 2026) ----------
  // Comme la flèche de la Terre sur la Lune : quand le ciel est là et que la Lune est hors de l'écran (ou
  // derrière la caméra), une petite Lune au bord de l'écran montre de quel côté elle est ; un appui va à
  // une vue nord en haut où elle dépasse au-dessus de la Terre.
  const indice = document.createElement('button');
  indice.type = 'button';
  indice.className = 'astre-indice';
  indice.hidden = true;
  // La vraie Lune, entièrement éclairée pour rester lisible (phase réelle : à la nouvelle Lune, un disque noir), avec son halo et la flèche de la Terre vue de la Lune
  // (demande du propriétaire du 3 décembre 2026 : la Lune dessinée dans un rond sombre faisait pâle figure à côté) ;
  // la Lune dessinée des menus en attendant les images
  indice.innerHTML = `<canvas class="astre-indice-image" width="64" height="64" hidden></canvas><span class="astre-indice-lune">${svgLune({ fraction: 1, classe: 'lune-icone' })}</span><i class="astre-indice-fleche"></i>`;
  const imageIndice = indice.querySelector('canvas');
  function peindreIndice() {
    const image = ciel?.imageLune?.();
    if (!image) return;
    const contexte = imageIndice.getContext('2d');
    contexte.clearRect(0, 0, 64, 64);
    contexte.drawImage(image, 0, 0, 64, 64);
    imageIndice.hidden = false;
    indice.querySelector('.astre-indice-lune').hidden = true;
  }
  map.getContainer().append(indice);
  const nommerIndice = () => {
    indice.setAttribute('aria-label', t('lune-visite.montrer-lune'));
    indice.title = t('lune-visite.montrer-lune');
  };
  nommerIndice();
  const ZOOM_INDICE = 1.8; // flèche de la Lune : seulement très dézoomé
  const MARGE_INDICE = { haut: 86, bas: 44, gauche: 30, droite: 72 }; // la flèche dépasse de 20 px
  function placerIndice() {
    const { clientWidth: l, clientHeight: h } = map.getContainer();
    // Seulement très dézoomé, la Terre vue en entier (demande du propriétaire du 17 novembre 2026 : dès l'apparition
    // des étoiles, elle venait trop tôt)
    if (map.getZoom() > ZOOM_INDICE || opaciteCiel(map.getZoom()) < 0.5) {
      indice.hidden = true;
      return;
    }
    const lune = ciel?.pointLune();
    const dansLecran = lune && lune.x > 0 && lune.x < l && lune.y > 0 && lune.y < h;
    if (dansLecran) {
      // Visible, ou cachée par la Terre : pas de flèche. Derrière le globe, sa direction n'a pas de sens (la flèche
      // partait n'importe où, retour du propriétaire du 17 novembre 2026) ; elle réapparaît en tournant la Terre.
      indice.hidden = true;
      return;
    }
    indice.hidden = false;
    peindreIndice();
    // Direction de la Lune par la vraie projection de la caméra, inclinaison comprise (avec la seule boussole, une vue
    // inclinée montrait le haut pour une Lune qui était en bas), ramenée au bord libre de l'écran
    const { lng, lat } = map.getCenter();
    const lune2 = getMoonPosition(new Date(instantEspace()), lat, lng);
    const cam = {
      bearing: map.getBearing(), pitch: map.getPitch(), fov: map.getVerticalFieldOfView(), largeur: l, hauteurEcran: h, padding: map.getPadding(),
    };
    const projection = projeterSoleil({ azimut: ((lune2.azimuth % 360) + 360) % 360, hauteur: lune2.altitude }, cam);
    const place = placerSoleil(projection, { largeur: l, hauteurEcran: h, marge: MARGE_INDICE, margeVisible: Math.max(l, h) });
    indice.style.transform = `translate(${place.x.toFixed(1)}px, ${place.y.toFixed(1)}px)`;
    indice.querySelector('.astre-indice-fleche').style.transform = `rotate(${place.angle.toFixed(1)}deg)`;
  }
  // La Lune du ciel est redessinée à l'image suivante : la flèche suit après elle
  map.on('move', () => requestAnimationFrame(placerIndice));
  map.on('resize', placerIndice);
  window.addEventListener('montis:heure-espace', () => requestAnimationFrame(placerIndice));
  map.on('idle', placerIndice);
  indice.addEventListener('click', (event) => {
    event.stopPropagation();
    import('./terre-vue-calcul.js').then(({ pointSousLune, vueLuneAuNord }) => {
      const vue = vueLuneAuNord(pointSousLune(new Date(instantEspace())));
      map.flyTo({ center: [vue.lng, vue.lat], zoom: Math.min(map.getZoom(), 1.4), bearing: 0, pitch: 0, duration: 2200 });
    });
  });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') fermer(); });
}
