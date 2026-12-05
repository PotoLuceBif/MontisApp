// Webcams (lot 4.4) : ce qui est commun à la carte Webcams de Météo, à la fiche des stations, des bike parks, des
// terrains et à la fiche du point. Vignettes en rangée, fiche d'une webcam (dernière image, son âge, journée en
// accéléré, lien vers Windy) et demande des webcams autour d'un point (relais api/webcams.js). Chargé à la demande.
import { t, poser, heureCourte, dateEtHeure } from './i18n.js';
import { langue } from './preferences.js';
import { requete, erreurHttp } from './requete.js';
import { formatDistance } from './unites.js';
import { ageImage, titreCourt, webcamsAutour } from './webcams-calcul.js';

const SVG_CAMERA = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="6.5" width="13.5" height="11" rx="2.5"/><path d="m16 11 5.5-3.2v8.4L16 13"/><circle cx="9.2" cy="12" r="2.6"/></svg>';
export const MINI_WEBCAM = `<svg class="mini-icone" viewBox="0 0 24 24"><rect x="2.5" y="6.5" width="13.5" height="11" rx="2.5"/><path d="m16 11 5.5-3.2v8.4L16 13"/><circle cx="9.2" cy="12" r="2.6"/></svg>`;
const CROIX = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';

// Webcams à moins de `km` du point, les plus proches d'abord ; [] si Windy n'en connaît pas. Lève en cas d'échec.
export async function chargerWebcamsAutour({ lng, lat }, km = 10, signal) {
  const reponse = await requete(`/api/webcams?pres=${lat.toFixed(2)},${lng.toFixed(2)}&km=${km}&lang=${langue()}`, { signal });
  if (!reponse.ok) throw erreurHttp(reponse);
  const { webcams = [] } = await reponse.json();
  return webcamsAutour(webcams, { lng, lat }).filter((w) => w.distance <= km);
}

// Texte de l'âge : « Il y a 8 min », « Image de 14h05 », « Image du 2 déc. à 14h05 »
export function texteAge(w) {
  const { minutes, etat } = w.age ?? ageImage(w.maj);
  if (minutes === null) return t('webcams.age-inconnu');
  if (etat === 'direct') return minutes < 2 ? t('webcams.age-instant') : t('webcams.age-minutes', { n: minutes });
  if (etat === 'ancienne') return t('webcams.age-heure', { heure: heureCourte(w.maj) });
  return t('webcams.age-date', { date: dateEtHeure(w.maj) });
}

// Mention demandée par Windy, au coin de ce qui montre ses images
export function creditWindy() {
  const p = document.createElement('p');
  p.className = 'webcam-credit';
  p.dataset.i18nHtml = 'webcams.credit';
  p.innerHTML = t('webcams.credit');
  return p;
}

// Rangée de vignettes qui défile ; `surChoix(w)` à l'appui. `distance` : afficher la distance de chacune
export function creerVignettes(liste, { surChoix, distance = true } = {}) {
  const rangee = document.createElement('div');
  rangee.className = 'webcam-vignettes';
  for (const w of liste) {
    const age = w.age ?? ageImage(w.maj);
    const bouton = document.createElement('button');
    bouton.type = 'button';
    bouton.className = `webcam-vignette age-${age.etat}`;
    bouton.innerHTML = `
      <span class="webcam-vignette-image">${w.vignette ? `<img src="${w.vignette}" alt="" loading="lazy" decoding="async" />` : SVG_CAMERA}<span class="webcam-age"></span></span>
      <span class="webcam-vignette-titre"></span>
      <span class="webcam-vignette-lieu"></span>
    `;
    bouton.querySelector('.webcam-age').textContent = texteAge({ ...w, age });
    bouton.querySelector('.webcam-vignette-titre').textContent = titreCourt(w);
    bouton.querySelector('.webcam-vignette-lieu').textContent = distance && Number.isFinite(w.distance)
      ? t('webcams.lieu-distance', { lieu: w.ville || w.pays, distance: formatDistance(w.distance * 1000) })
      : w.ville || w.pays;
    const image = bouton.querySelector('img');
    image?.addEventListener('error', () => image.replaceWith(document.createRange().createContextualFragment(SVG_CAMERA)));
    bouton.addEventListener('click', () => surChoix?.(w));
    rangee.append(bouton);
  }
  return rangee;
}

// Bloc « Webcams » d'une fiche (station, bike park, terrain, point) : titre, vignettes autour du point, ou rien du
// tout s'il n'y en a pas (le bloc reste caché) ; « indisponible » discret en cas d'échec
export function creerBlocWebcams(point, { km = 10, titre = 'webcams.titre-bloc' } = {}) {
  const bloc = document.createElement('section');
  bloc.className = 'webcam-bloc';
  bloc.hidden = true;
  bloc.innerHTML = '<h3 class="webcam-bloc-titre"></h3><p class="webcam-bloc-etat" hidden></p>';
  poser(bloc.querySelector('h3'), titre);
  const controle = new AbortController();
  chargerWebcamsAutour(point, km, controle.signal)
    .then((liste) => {
      if (!liste.length) return;
      bloc.append(creerVignettes(liste.slice(0, 12), { surChoix: (w) => ouvrirWebcam(w) }), creditWindy());
      bloc.hidden = false;
    })
    .catch((erreur) => {
      if (erreur.name === 'AbortError') return;
      console.warn('Webcams indisponibles :', erreur);
    });
  bloc.arreter = () => controle.abort();
  return bloc;
}

// Fiche d'une webcam, par-dessus tout : dernière image (aperçu de Windy, jamais agrandi au-delà de sa taille), son
// âge, la journée en accéléré (lecteur de Windy), le lien vers sa page. Échap ou ✕ la ferme.
let ouverte = null;
export function ouvrirWebcam(w, { surFermer = () => {} } = {}) {
  ouverte?.fermer();
  const age = w.age ?? ageImage(w.maj);
  const fond = document.createElement('div');
  fond.className = 'webcam-fiche-fond';
  const fiche = document.createElement('div');
  fiche.className = `webcam-fiche age-${age.etat}`;
  fiche.setAttribute('role', 'dialog');
  fiche.setAttribute('aria-modal', 'true');
  fiche.innerHTML = `
    <header class="webcam-fiche-tete">
      <span class="webcam-fiche-icone">${SVG_CAMERA}</span>
      <div class="webcam-fiche-noms"><strong></strong><small></small></div>
      <button type="button" class="webcam-fiche-fermer">${CROIX}</button>
    </header>
    <a class="webcam-fiche-image" target="_blank" rel="noopener noreferrer"><img alt="" /></a>
    <p class="webcam-fiche-age"></p>
    <div class="webcam-fiche-actions">
      <button type="button" class="webcam-fiche-journee"></button>
      <button type="button" class="webcam-fiche-jour" aria-pressed="false"></button>
      <a class="webcam-fiche-lien" target="_blank" rel="noopener noreferrer"></a>
    </div>
  `;
  fiche.querySelector('strong').textContent = titreCourt(w);
  fiche.querySelector('small').textContent = [w.ville, w.pays].filter(Boolean).join(', ');
  const fermer = fiche.querySelector('.webcam-fiche-fermer');
  fermer.setAttribute('aria-label', t('webcams.fermer'));
  fermer.title = t('webcams.fermer');
  const lienImage = fiche.querySelector('.webcam-fiche-image');
  lienImage.href = w.lien;
  lienImage.setAttribute('aria-label', t('webcams.voir-windy'));
  const image = lienImage.querySelector('img');
  image.addEventListener('error', () => {
    lienImage.classList.add('sans-image');
    image.remove();
    lienImage.textContent = t('webcams.image-absente');
  });
  if (w.apercu) image.src = w.apercu;
  else image.dispatchEvent(new Event('error'));
  const texte = fiche.querySelector('.webcam-fiche-age');
  texte.textContent = age.etat === 'perimee' ? t('webcams.perimee', { age: texteAge({ ...w, age }) }) : texteAge({ ...w, age });
  const journee = fiche.querySelector('.webcam-fiche-journee');
  journee.hidden = !w.lecteur;
  journee.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5-11-6.5Z"/></svg><span></span>`;
  poser(journee.querySelector('span'), 'webcams.journee');
  journee.addEventListener('click', () => {
    // Le lecteur de Windy remplace l'image ; il garde son propre lien vers Windy
    const cadre = document.createElement('iframe');
    cadre.className = 'webcam-fiche-lecteur';
    cadre.src = w.lecteur;
    cadre.title = t('webcams.journee');
    cadre.allow = 'fullscreen';
    lienImage.replaceWith(cadre);
    journee.hidden = true;
    jour.hidden = true;
  });
  // La nuit, beaucoup d'images sont noires : Windy garde la dernière prise de jour
  const jour = fiche.querySelector('.webcam-fiche-jour');
  jour.hidden = !w.apercuJour || !w.apercu;
  jour.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/></svg><span></span>`;
  poser(jour.querySelector('span'), 'webcams.image-jour');
  jour.addEventListener('click', () => {
    const deJour = jour.getAttribute('aria-pressed') !== 'true';
    jour.setAttribute('aria-pressed', String(deJour));
    image.src = deJour ? w.apercuJour : w.apercu;
    texte.textContent = deJour ? t('webcams.derniere-jour') : (age.etat === 'perimee' ? t('webcams.perimee', { age: texteAge({ ...w, age }) }) : texteAge({ ...w, age }));
    poser(jour.querySelector('span'), deJour ? 'webcams.image-actuelle' : 'webcams.image-jour');
  });
  const lien = fiche.querySelector('.webcam-fiche-lien');
  lien.href = w.lien;
  lien.innerHTML = `<span></span> <span aria-hidden="true">↗</span>`;
  poser(lien.querySelector('span'), 'webcams.voir-windy');
  fiche.append(creditWindy());
  fond.append(fiche);
  document.body.append(fond);

  const surTouche = (event) => {
    if (event.key === 'Escape') fin();
  };
  function fin() {
    if (ouverte !== instance) return;
    ouverte = null;
    window.removeEventListener('keydown', surTouche);
    fond.remove();
    surFermer();
  }
  const instance = { fermer: fin };
  ouverte = instance;
  fermer.addEventListener('click', fin);
  fond.addEventListener('click', (event) => {
    if (event.target === fond) fin();
  });
  window.addEventListener('keydown', surTouche);
  fermer.focus({ preventScroll: true });
  return instance;
}
