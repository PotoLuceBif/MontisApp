// État du réseau : service worker, indicateur « hors ligne » et date des données enregistrées.
import { basculerFondHorsLigne } from './fond-de-carte.js';
import { dateEtHeure, poser, t } from './i18n.js';
import { suivreMisesAJour } from './mise-a-jour.js';
import { suivreConnexionLente } from './connexion-lente.js';

const EN_TETE_DATE = 'x-montis-date';

let reseauCoupe = !navigator.onLine;
let reseauDefaillant = false; // connecté en apparence, mais le service worker n'obtient plus rien
let dateDonnees = null;
let demandeInstallation = null;
const ecouteursInstallation = new Set();

export const estHorsLigne = () => reseauCoupe || reseauDefaillant;

// Retour du réseau : ce qui a échoué pendant la coupure se relance de lui-même, sans attendre
// la prochaine actualisation ni un appui sur « Réessayer ». Renvoie de quoi se désabonner.
export function auRetourDuReseau(action) {
  const ecouteur = ({ detail: horsLigne }) => {
    if (!horsLigne) action();
  };
  window.addEventListener('reseau-change', ecouteur);
  return () => window.removeEventListener('reseau-change', ecouteur);
}

export const dateLisible = dateEtHeure;

// La date d'une réponse servie depuis les données enregistrées, sinon null
export function dateHorsLigne(reponse) {
  const date = Number(reponse.headers.get(EN_TETE_DATE));
  return Number.isFinite(date) && date > 0 ? date : null;
}

export const texteDonneesDu = (date) => t('hl.donnees-du', { date: dateLisible(date) });

export const installationPossible = () => Boolean(demandeInstallation);

export const applicationInstallee = () =>
  window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

export async function installerApplication() {
  if (!demandeInstallation) return;
  const demande = demandeInstallation;
  demandeInstallation = null;
  await demande.prompt();
  ecouteursInstallation.forEach((ecouteur) => ecouteur());
}

export function surInstallationChangee(ecouteur) {
  ecouteursInstallation.add(ecouteur);
}

// Les tuiles en échec pendant la coupure ne sont jamais redemandées : la carte restait grise
// par endroits jusqu'au prochain déplacement. Seules les sources affichées sont relues.
function redemanderTuiles(map) {
  const style = map.getStyle();
  if (!style) return;
  const affichees = new Set(style.layers
    .filter((couche) => couche.source && couche.layout?.visibility !== 'none')
    .map((couche) => couche.source));
  if (style.terrain?.source) affichees.add(style.terrain.source);
  for (const id of affichees) {
    const source = style.sources[id];
    // Tuiles du réseau, directes ou par un protocole de Montis qui le lit ; pas celles calculées (pentes, ombres…)
    if (!source?.tiles?.some((adresse) => /^(https?|montis-(fond|geol|globe)):/.test(adresse))) continue;
    try {
      map.refreshTiles(id);
    } catch (erreur) {
      console.warn('Tuiles non redemandées :', id, erreur);
    }
  }
}

export function initHorsLigne(map) {
  const pastille = document.createElement('div');
  pastille.className = 'hl-pastille';
  pastille.setAttribute('role', 'status');
  pastille.hidden = true;
  document.body.append(pastille);

  let etaitHorsLigne = false;
  // Même pastille pour « Connexion lente », seulement informative ; hors ligne passe avant
  const lenteur = suivreConnexionLente(map, () => majEtat());

  function majEtat() {
    const horsLigne = estHorsLigne();
    const lente = !horsLigne && lenteur.lente();
    document.documentElement.dataset.reseau = horsLigne ? 'hors-ligne' : 'en-ligne';
    pastille.hidden = !horsLigne && !lente;
    pastille.classList.toggle('hl-lente', lente);
    if (lente) poser(pastille, 'hl.lente');
    else if (dateDonnees) poser(pastille, 'hl.hors-ligne-date', { date: dateLisible(dateDonnees) });
    else poser(pastille, 'hl.hors-ligne');
    if (horsLigne === etaitHorsLigne) return;
    etaitHorsLigne = horsLigne;
    if (!horsLigne) dateDonnees = null;
    basculerFondHorsLigne(map, horsLigne);
    if (!horsLigne) redemanderTuiles(map);
    window.dispatchEvent(new CustomEvent('reseau-change', { detail: horsLigne }));
  }

  window.addEventListener('online', () => {
    reseauCoupe = false;
    reseauDefaillant = false;
    majEtat();
  });
  window.addEventListener('offline', () => {
    reseauCoupe = true;
    majEtat();
  });

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    demandeInstallation = event;
    ecouteursInstallation.forEach((ecouteur) => ecouteur());
  });
  window.addEventListener('appinstalled', () => {
    demandeInstallation = null;
    ecouteursInstallation.forEach((ecouteur) => ecouteur());
  });

  // Hors ligne, chaque tuile absente déclencherait une erreur : elles sont attendues. En ligne, une tuile
  // qui n'arrive pas (liaison qui traîne, service en panne) n'est qu'un avertissement : la carte s'en remet
  map.on('error', (event) => {
    if (estHorsLigne()) return;
    const erreur = event.error ?? event;
    if (erreur?.name === 'AJAXError' || /Failed to fetch|NetworkError|Load failed/.test(erreur?.message ?? '')) console.warn('Tuile non reçue :', erreur?.message ?? erreur);
    else console.error(erreur);
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', ({ data }) => {
      if (data?.type === 'donnees-enregistrees') {
        // On affiche la plus ancienne : c'est elle qui dit jusqu'où faire confiance
        dateDonnees = dateDonnees ? Math.min(dateDonnees, data.date) : data.date;
        reseauDefaillant = true;
        majEtat();
      } else if (data?.type === 'reseau-retabli') {
        reseauDefaillant = false;
        majEtat();
      }
    });
    // Le développement n'en a pas : il masquerait les modifications
    if (import.meta.env.PROD) {
      // Une première installation précharge toute l'appli (près de 8 Mo) : une fois la carte au repos,
      // pour laisser passer d'abord ses tuiles (lot 0.8). Au plus tard après 20 s.
      let inscrit = false;
      const inscrire = () => {
        if (inscrit) return;
        inscrit = true;
        // updateViaCache : /sw.js toujours relu sur le serveur, jamais dans le cache HTTP
        navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(suivreMisesAJour, (erreur) => {
          console.warn('Mode hors ligne indisponible :', erreur);
        });
      };
      map.once('idle', inscrire);
      setTimeout(inscrire, 20000);
    }
  }

  majEtat();
}
