// Lieu d'où regarder une planète (« Visible cette nuit ? », demande du propriétaire du 3 décembre 2026) : là où je
// suis (position du téléphone), ou une ville cherchée (Photon), pour savoir si on la verra de là-bas. Chargé au
// premier appui sur « Vérifier » de la bulle d'une planète (lune-bulle.js).
import { erreurHttp, messageErreur, requete } from './requete.js';
import { langue } from './preferences.js';
import { poser, t } from './i18n.js';

const API_RECHERCHE = 'https://photon.komoot.io/api/';
const API_INVERSE = 'https://photon.komoot.io/reverse';
const ICONE_ICI = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/><circle cx="12" cy="12" r="7"/></svg>';
const ICONE_LOUPE = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>';

const arrondi = (x) => Math.round(x * 100) / 100;
const nomDe = (p) => p?.name ?? p?.city ?? p?.county ?? null;

// Remplit `conteneur` du choix ; `surChoix({ lng, lat, nom })` quand un lieu est choisi, `centre` oriente la recherche
export function ouvrirChoixLieu(conteneur, { centre, surChoix }) {
  conteneur.hidden = false;
  conteneur.innerHTML = `
    <button type="button" class="planete-lieu-ici">${ICONE_ICI}<span></span></button>
    <label class="planete-lieu-recherche">${ICONE_LOUPE}<input type="search" autocomplete="off" enterkeyhint="search"></label>
    <p class="planete-lieu-message" hidden></p>
    <div class="planete-lieu-resultats" role="listbox"></div>
  `;
  const ici = conteneur.querySelector('.planete-lieu-ici');
  const champ = conteneur.querySelector('input');
  const note = conteneur.querySelector('.planete-lieu-message');
  const liste = conteneur.querySelector('.planete-lieu-resultats');
  poser(ici.querySelector('span'), 'planete.ici');
  champ.placeholder = t('planete.chercher-lieu');
  champ.setAttribute('aria-label', t('planete.chercher-lieu'));
  // Le choix déplie la bulle : on le fait venir à l'écran (la bulle défile)
  requestAnimationFrame(() => conteneur.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  const message = (texte) => {
    note.textContent = texte ?? '';
    note.hidden = !texte;
  };

  // ---------- Là où je suis ----------
  ici.addEventListener('click', () => {
    if (!navigator.geolocation) {
      message(t('planete.position-echec'));
      return;
    }
    message(t('planete.localisation'));
    ici.disabled = true;
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      const lieu = { lng: arrondi(coords.longitude), lat: arrondi(coords.latitude), nom: t('planete.ta-position') };
      // Le nom de la commune si Photon répond vite, sinon « ta position »
      try {
        const params = new URLSearchParams({ lat: String(coords.latitude), lon: String(coords.longitude), lang: langue() === 'en' ? 'en' : 'fr' });
        const reponse = await requete(`${API_INVERSE}?${params}`, {}, 5000);
        if (reponse.ok) lieu.nom = nomDe((await reponse.json())?.features?.[0]?.properties) ?? lieu.nom;
      } catch { /* nom générique */ }
      ici.disabled = false;
      surChoix(lieu);
    }, (erreur) => {
      ici.disabled = false;
      message(t(erreur?.code === 1 ? 'planete.position-refusee' : 'planete.position-echec'));
    }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 10 * 60000 });
  });

  // ---------- Recherche d'une ville ----------
  let controleur = null;
  let attente = null;
  async function chercher(texte) {
    controleur?.abort();
    const courant = new AbortController();
    controleur = courant;
    message(t('meteo.recherche-attente'));
    const params = new URLSearchParams({ q: texte, limit: '5', lang: langue() === 'en' ? 'en' : 'fr', osm_tag: 'place' });
    if (centre) {
      params.set('lat', centre.lat.toFixed(3));
      params.set('lon', centre.lng.toFixed(3));
    }
    try {
      const reponse = await requete(`${API_RECHERCHE}?${params}`, { signal: courant.signal });
      if (!reponse.ok) throw erreurHttp(reponse);
      const donnees = await reponse.json();
      if (controleur !== courant) return;
      const resultats = (donnees?.features ?? []).filter((f) => nomDe(f?.properties) && f.geometry?.coordinates?.length === 2);
      message(resultats.length ? null : t('meteo.recherche-vide'));
      liste.replaceChildren(...resultats.map((feature) => {
        const p = feature.properties;
        const ligne = document.createElement('button');
        ligne.type = 'button';
        ligne.setAttribute('role', 'option');
        ligne.innerHTML = '<strong></strong><small></small>';
        ligne.querySelector('strong').textContent = nomDe(p);
        ligne.querySelector('small').textContent = [p.state ?? p.county, p.country].filter(Boolean).join(' · ');
        ligne.addEventListener('click', () => {
          const [lng, lat] = feature.geometry.coordinates;
          surChoix({ lng: arrondi(lng), lat: arrondi(lat), nom: nomDe(p) });
        });
        return ligne;
      }));
    } catch (erreur) {
      if (erreur?.name === 'AbortError' || controleur !== courant) return;
      liste.replaceChildren();
      message(messageErreur(erreur));
    }
  }
  champ.addEventListener('input', () => {
    clearTimeout(attente);
    const texte = champ.value.trim();
    if (texte.length < 2) {
      controleur?.abort();
      liste.replaceChildren();
      message(null);
      return;
    }
    attente = setTimeout(() => chercher(texte), 350);
  });
  champ.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    liste.querySelector('button')?.click();
  });
}
