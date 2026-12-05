// « Pluie et pression » (4 décembre 2026, demande du propriétaire) : une seule tuile de Météo pour les deux cartes
// qu'on regarde de loin, le radar de pluie et la carte de pression, choisies par deux onglets en tête du panneau.
// Une seule des deux à la fois ; le choix est gardé (`meteo-carte`). Chargé à la première ouverture.
import { creerRadarPluie } from './meteo.js';
import { creerPression } from './pression.js';
import { lire, ecrire } from './reglages.js';
import { poser } from './i18n.js';

const CARTES = ['pluie', 'pression'];

export function creerCartesMeteo(map) {
  const modules = { pluie: creerRadarPluie(map), pression: creerPression(map) };
  const panneau = document.createElement('div');
  panneau.className = 'cartes-meteo';
  const onglets = document.createElement('div');
  onglets.className = 'segments cartes-meteo-onglets';
  onglets.setAttribute('role', 'tablist');
  const boutons = {};
  for (const carte of CARTES) {
    const bouton = document.createElement('button');
    bouton.type = 'button';
    bouton.setAttribute('role', 'tab');
    bouton.dataset.carte = carte;
    poser(bouton, `cartes.${carte}`);
    bouton.addEventListener('click', () => choisir(carte));
    boutons[carte] = bouton;
    onglets.append(bouton);
  }
  panneau.append(onglets, modules.pluie.panneau, modules.pression.panneau);

  let choix = CARTES.includes(lire('meteo-carte', 'pluie')) ? lire('meteo-carte', 'pluie') : 'pluie';
  let actif = false;
  let fermeture = null;

  function majOnglets() {
    for (const carte of CARTES) {
      const choisi = carte === choix;
      boutons[carte].classList.toggle('actif', choisi);
      boutons[carte].setAttribute('aria-selected', String(choisi));
      modules[carte].panneau.hidden = !choisi;
    }
  }

  function choisir(carte) {
    if (carte === choix || !CARTES.includes(carte)) return;
    if (actif) modules[choix].desactiver();
    choix = carte;
    ecrire('meteo-carte', carte);
    majOnglets();
    if (actif) modules[choix].activer({ onFermer: fermeture });
  }
  majOnglets();

  return {
    id: 'radar',
    reseauRequis: true,
    labelCle: 'cartes.titre',
    icone: 'radar',
    panneau,
    activer({ onFermer } = {}) {
      actif = true;
      fermeture = onFermer ?? null;
      modules[choix].activer({ onFermer: fermeture });
    },
    desactiver() {
      actif = false;
      modules[choix].desactiver();
    },
    // Une pastille rouvre le panneau sur sa carte (montis:ouvrir-module avec `section`)
    ouvrirSection(section) {
      choisir(section);
      return onglets;
    },
  };
}
