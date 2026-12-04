// Choix d'un endroit sur la carte, comme dans les applis de cartes (demande du propriétaire du 25 novembre 2026) : un
// repère fixe au centre, qui se soulève pendant qu'on déplace la carte dessous et se repose à l'arrêt ; un appui sur la
// carte y va ; un bouton valide. Commun à Horizon (« Regarder d'ici ») et au lieu de la Météo (« Prévisions ici »,
// 4 décembre 2026). Chargé avec le module qui s'en sert.
import { poser } from './i18n.js';
import { bloquerFiches } from './fiche.js';

// `valider({ lng, lat })` à la validation ; `annuler()` si on renonce (bouton, Échap) ; `libelle` : clé du bouton
export function choisirEndroit(map, { valider, annuler = () => {}, libelle = 'lieu.regarder-ici', titre = 'lieu.placer-repere', aide = 'lieu.placer-aide' }) {
  // Bandes et panneaux s'effacent : la carte est toute à soi le temps du choix
  window.dispatchEvent(new CustomEvent('montis:plein-ecran', { detail: { actif: true } }));
  document.body.classList.add('choix-endroit-actif');
  const viseur = document.createElement('div');
  viseur.className = 'choix-endroit-viseur';
  viseur.setAttribute('aria-hidden', 'true');
  viseur.innerHTML = '<img src="/pins/recherche.svg" alt="" width="48" height="48" /><i></i>';
  const carte = document.createElement('div');
  carte.className = 'choix-endroit';
  carte.setAttribute('role', 'dialog');
  carte.innerHTML = `
    <div class="choix-endroit-textes"><strong></strong><small></small></div>
    <div class="choix-endroit-actions">
      <button type="button" class="choix-endroit-annuler"></button>
      <button type="button" class="choix-endroit-valider"></button>
    </div>
  `;
  poser(carte.querySelector('strong'), titre);
  poser(carte.querySelector('small'), aide);
  poser(carte.querySelector('.choix-endroit-annuler'), 'panorama.annuler');
  poser(carte.querySelector('.choix-endroit-valider'), libelle);
  document.body.append(viseur, carte);
  bloquerFiches(true);
  const bouge = () => viseur.classList.add('bouge');
  const pose = () => viseur.classList.remove('bouge');
  const finir = () => {
    viseur.remove();
    carte.remove();
    document.body.classList.remove('choix-endroit-actif');
    bloquerFiches(false);
    map.off('click', surClic);
    map.off('movestart', bouge);
    map.off('moveend', pose);
    window.removeEventListener('keydown', surTouche);
  };
  const renoncer = () => {
    finir();
    annuler();
  };
  const valide = () => {
    const { lng, lat } = map.getCenter();
    finir();
    valider({ lng, lat });
  };
  const surClic = (event) => map.easeTo({ center: event.lngLat, duration: 450 });
  const surTouche = (event) => {
    if (event.key === 'Escape') renoncer();
    if (event.key === 'Enter') valide();
  };
  carte.querySelector('.choix-endroit-annuler').addEventListener('click', renoncer);
  carte.querySelector('.choix-endroit-valider').addEventListener('click', valide);
  map.on('click', surClic);
  map.on('movestart', bouge);
  map.on('moveend', pose);
  window.addEventListener('keydown', surTouche);
  return renoncer;
}
