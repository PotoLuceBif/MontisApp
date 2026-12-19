// Frise météo heure par heure : des lignes empilées sur un même axe du temps. L'heure touchée
// se lit sur la frise même : sa valeur dans la légende de chaque ligne, l'heure sur l'axe.
// Commune à Météo › Conditions locales et à la fiche du point.
import { PALIERS_VENT, paletteInterface, palierVent } from './vent-cadran.js';
import { pointCardinal } from './vent-calcul.js';
import {
  bornesEchelle,
  changementsDeJour,
  couleurTemperature,
  cumulNeige,
  directionMoyenne,
  estNeige,
  niveauOrage,
  periodesNeige,
  plafondPluie,
  plafondVent,
} from './frise-calcul.js';
import {
  formatAltitude,
  formatCumulNeige,
  formatNeige,
  formatPluie,
  formatTemp,
  formatVent,
  imperial,
  pourcent,
  versAltitude,
  versTemp,
} from './unites.js';
import { creerFlocon } from './meteo-icone.js';
import { lire, ecrire } from './reglages.js';
import { nomJour, t, ta, ti, poser } from './i18n.js';

// Champs horaires d'Open-Meteo que la frise sait lire
export const CHAMPS_FRISE = [
  'temperature_2m',
  'precipitation',
  'precipitation_probability',
  'snowfall',
  'weather_code',
  'wind_speed_10m',
  'wind_gusts_10m',
  'wind_direction_10m',
  'cape',
  'cloud_cover_low',
  'freezing_level_height',
];

// Hauteur du tracé de chaque ligne, sans sa légende
const LIGNES = {
  temperature: 52,
  precipitations: 30,
  vent: 44,
  orage: 12,
  nuages: 12,
  isotherme: 36,
};
const ORDRE = Object.keys(LIGNES);
const LEGENDE = 15; // titre, valeur lue et résumé au-dessus de chaque tracé
const ECART = 7;
const AXE = 18;
const MARGE = 2;
const FLECHES = 13; // flèches de direction sous le vent
const BANDE_NEIGE = 16; // flocon et centimètres au-dessus des barres, s'il neige
const CLE_REGLAGE = 'meteo-frise-lignes';

const NIVEAUX_ORAGE = ['frise.orage-0', 'frise.orage-1', 'frise.orage-2', 'frise.orage-3'];

export function creerFrise({ lignes = null, choix = true, onHeure = () => {} } = {}) {
  const section = document.createElement('div');
  section.className = 'frise';
  section.innerHTML = `
    <div class="frise-outils">
      <p class="frise-aide" ${ti('frise.aide')}>${t('frise.aide')}</p>
      ${choix ? `<button type="button" class="frise-bouton-lignes" aria-expanded="false">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>
        <span ${ti('frise.lignes')}>${t('frise.lignes')}</span>
      </button>` : ''}
    </div>
    ${choix ? `<div class="frise-choix" role="group" hidden ${ta('aria-label', 'frise.lignes-aria')}></div>` : ''}
    <p class="frise-neige" hidden></p>
    <canvas class="frise-graphique" tabindex="0" role="img" ${ta('aria-label', 'frise.aria')}></canvas>
    <div class="frise-lecture" aria-live="polite"></div>
    <p class="frise-legende" hidden></p>
    <p class="frise-note" hidden></p>
  `;
  const canvas = section.querySelector('canvas');
  const lecture = section.querySelector('.frise-lecture');
  const note = section.querySelector('.frise-note');
  const ligneNeige = section.querySelector('.frise-neige');
  const legendeOrage = section.querySelector('.frise-legende');
  const boutonLignes = section.querySelector('.frise-bouton-lignes');
  const zoneChoix = section.querySelector('.frise-choix');
  const ctx = canvas.getContext('2d');

  const lignesFixes = Array.isArray(lignes);
  let visibles = lignesFixes ? lignes : lireLignes();
  let donnees = null;
  let indices = [];
  let elevation = null;
  let curseur = 0; // rang dans `indices`
  let lues = {}; // valeur de chaque ligne à l'heure lue
  let largeur = 0;
  let hauteur = 0;
  let pas = 0;

  function lireLignes() {
    const enregistre = lire(CLE_REGLAGE, null);
    const valides = Array.isArray(enregistre) ? ORDRE.filter((id) => enregistre.includes(id)) : [];
    return valides.length ? valides : [...ORDRE];
  }

  // Une ligne n'apparaît que si le modèle fournit sa donnée
  const disponible = (id) => {
    if (!donnees) return false;
    const champ = {
      temperature: 'temperature_2m',
      precipitations: 'precipitation',
      vent: 'wind_speed_10m',
      orage: 'cape',
      nuages: 'cloud_cover_low',
      isotherme: 'freezing_level_height',
    }[id];
    return indices.some((index) => Number.isFinite(donnees[champ]?.[index]) || (id === 'orage' && Number.isFinite(donnees.weather_code?.[index])));
  };
  const affichees = () => ORDRE.filter((id) => visibles.includes(id) && disponible(id));
  const valeur = (champ, rang) => donnees?.[champ]?.[indices[rang]];

  // --- Choix des lignes ---
  function construireChoix() {
    if (!zoneChoix) return;
    zoneChoix.replaceChildren();
    ORDRE.forEach((id) => {
      const bouton = document.createElement('button');
      bouton.type = 'button';
      bouton.className = `frise-puce frise-puce-${id}`;
      bouton.dataset.ligne = id;
      bouton.setAttribute('aria-pressed', String(visibles.includes(id)));
      poser(bouton, `frise.${id}`);
      zoneChoix.appendChild(bouton);
    });
  }
  boutonLignes?.addEventListener('click', () => {
    const ouvrir = zoneChoix.hidden;
    zoneChoix.hidden = !ouvrir;
    boutonLignes.setAttribute('aria-expanded', String(ouvrir));
  });
  zoneChoix?.addEventListener('click', (event) => {
    const bouton = event.target.closest('.frise-puce');
    if (!bouton) return;
    const id = bouton.dataset.ligne;
    const actif = visibles.includes(id);
    // Toujours au moins une ligne : sinon la frise n'aurait plus de sens
    if (actif && visibles.length === 1) return;
    visibles = actif ? visibles.filter((autre) => autre !== id) : ORDRE.filter((autre) => autre === id || visibles.includes(autre));
    ecrire(CLE_REGLAGE, visibles);
    bouton.setAttribute('aria-pressed', String(!actif));
    rendre();
  });
  construireChoix();

  // --- Géométrie ---
  const neiges = () => periodesNeige(donnees?.snowfall, indices);
  const hauteurLigne = (id) => LEGENDE + LIGNES[id] + (id === 'vent' ? FLECHES : 0) + (id === 'precipitations' && neiges().length ? BANDE_NEIGE : 0);
  const hauteurTotale = () => affichees().reduce((total, id) => total + hauteurLigne(id) + ECART, MARGE) + AXE;
  const xCentre = (rang) => MARGE + (rang + 0.5) * pas;
  const xBord = (rang) => MARGE + rang * pas;
  // Hauteurs des tracés, sans les légendes : les traits verticaux s'y arrêtent pour ne pas barrer
  // les textes ; le dernier descend jusqu'à l'axe
  function tranches() {
    let y = MARGE;
    const liste = affichees().map((id) => {
      const tranche = [y + LEGENDE - 2, y + hauteurLigne(id) + 2];
      y += hauteurLigne(id) + ECART;
      return tranche;
    });
    if (liste.length) liste.at(-1)[1] = hauteur - AXE;
    return liste;
  }
  function traitVertical(x) {
    ctx.beginPath();
    tranches().forEach(([haut, bas]) => {
      ctx.moveTo(x, haut);
      ctx.lineTo(x, bas);
    });
    ctx.stroke();
  }

  function couleurs() {
    const style = getComputedStyle(section);
    const lireVar = (nom) => style.getPropertyValue(nom).trim();
    return {
      texte: lireVar('--texte'),
      texte2: lireVar('--texte-2'),
      bord: lireVar('--bord'),
      surface: lireVar('--surface'),
      accent: lireVar('--accent'),
      accentTexte: lireVar('--accent-texte'),
      chaud: lireVar('--frise-chaud'),
      froid: lireVar('--frise-froid'),
      pluie: lireVar('--frise-pluie'),
      neige: lireVar('--frise-neige'),
      iso: lireVar('--frise-iso'),
      rafale: lireVar('--vent-rafale'),
      orage: [null, lireVar('--orage-1'), lireVar('--orage-2'), lireVar('--orage-3')],
      vent: paletteInterface(),
      police: style.fontFamily,
    };
  }

  // Titre et valeur de l'heure lue à gauche, résumé de la période à droite s'il reste la place.
  // `resume` peut être une liste de formes, de la plus longue à la plus courte.
  function legende(c, y, id, titre, resume) {
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.font = `500 10.5px ${c.police}`;
    ctx.fillStyle = c.texte2;
    ctx.fillText(titre, MARGE, y + 10);
    let fin = MARGE + ctx.measureText(titre).width;
    const lu = lues[id];
    if (lu) {
      ctx.font = `700 11px ${c.police}`;
      ctx.fillStyle = lu.couleur || c.texte;
      ctx.fillText(lu.texte, fin + 6, y + 10);
      fin += 6 + ctx.measureText(lu.texte).width;
    }
    ctx.font = `500 10px ${c.police}`;
    const forme = [resume].flat().find((texte) => texte && fin + 12 + ctx.measureText(texte).width <= largeur - MARGE);
    if (!forme) return;
    ctx.textAlign = 'right';
    ctx.fillStyle = c.texte2;
    ctx.fillText(forme, largeur - MARGE, y + 10);
  }

  // Courbe continue, coupée là où la donnée manque
  function courbe(champ, yDe) {
    ctx.beginPath();
    let ouvert = false;
    indices.forEach((_, rang) => {
      const v = valeur(champ, rang);
      if (!Number.isFinite(v)) {
        ouvert = false;
        return;
      }
      if (ouvert) ctx.lineTo(xCentre(rang), yDe(v));
      else ctx.moveTo(xCentre(rang), yDe(v));
      ouvert = true;
    });
  }

  function extremes(champ) {
    const valeurs = indices.map((_, rang) => valeur(champ, rang)).filter(Number.isFinite);
    return valeurs.length ? { min: Math.min(...valeurs), max: Math.max(...valeurs) } : null;
  }

  // --- Lignes ---
  function dessinerTemperature(c, y) {
    const ext = extremes('temperature_2m');
    legende(c, y, 'temperature', t('frise.temperature'), ext && t('frise.min-max', { min: formatTemp(ext.min, { court: true }), max: formatTemp(ext.max, { court: true }) }));
    const haut = y + LEGENDE;
    const h = LIGNES.temperature;
    const degres = indices.map((_, rang) => versTemp(valeur('temperature_2m', rang)));
    const bornes = bornesEchelle(degres, { pas: imperial() ? 5 : 2, ecartMin: imperial() ? 10 : 6 });
    if (!bornes) return null;
    const yDe = (celsius) => haut + h - ((versTemp(celsius) - bornes.bas) / (bornes.haut - bornes.bas)) * h;
    // Couleur selon la température à chaque hauteur (demande du propriétaire du 4 décembre 2026) : bleu sous 0 °C,
    // jaune, orange, rouge en montant ; un fond léger sous la courbe pour la lire d'un coup d'œil
    const degrade = ctx.createLinearGradient(0, haut, 0, haut + h);
    const fond = ctx.createLinearGradient(0, haut, 0, haut + h);
    for (let f = 0; f <= 1.0001; f += 0.04) {
      const affiche = bornes.haut - f * (bornes.haut - bornes.bas);
      const celsius = imperial() ? ((affiche - 32) * 5) / 9 : affiche;
      const couleur = couleurTemperature(celsius);
      degrade.addColorStop(Math.min(1, f), couleur);
      fond.addColorStop(Math.min(1, f), couleur.replace('rgb(', 'rgba(').replace(')', ', 0.16)'));
    }
    const yZero = Math.max(haut, Math.min(haut + h, yDe(0)));
    if (yZero > haut && yZero < haut + h) {
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = couleurTemperature(0);
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(MARGE, Math.round(yZero) + 0.5);
      ctx.lineTo(largeur - MARGE, Math.round(yZero) + 0.5);
      ctx.stroke();
      ctx.restore();
    }
    // Fond sous la courbe, jusqu'au bas de la ligne
    const premier = indices.findIndex((_, rang) => Number.isFinite(valeur('temperature_2m', rang)));
    let dernier = -1;
    indices.forEach((_, rang) => { if (Number.isFinite(valeur('temperature_2m', rang))) dernier = rang; });
    if (premier >= 0) {
      courbe('temperature_2m', yDe);
      ctx.lineTo(xCentre(dernier), haut + h);
      ctx.lineTo(xCentre(premier), haut + h);
      ctx.closePath();
      ctx.fillStyle = fond;
      ctx.fill();
    }
    courbe('temperature_2m', yDe);
    ctx.strokeStyle = degrade;
    ctx.lineWidth = 2.6;
    ctx.stroke();
    // Plus chaud et plus froid, écrits à leur place sur la courbe : la journée se lit sans toucher
    let rangMax = -1;
    let rangMin = -1;
    indices.forEach((_, rang) => {
      const v = valeur('temperature_2m', rang);
      if (!Number.isFinite(v)) return;
      if (rangMax < 0 || v > valeur('temperature_2m', rangMax)) rangMax = rang;
      if (rangMin < 0 || v < valeur('temperature_2m', rangMin)) rangMin = rang;
    });
    if (rangMax >= 0 && valeur('temperature_2m', rangMax) - valeur('temperature_2m', rangMin) >= 2) {
      ctx.save();
      ctx.font = `700 10.5px ${c.police}`;
      ctx.lineWidth = 3;
      ctx.strokeStyle = c.surface;
      for (const [rang, dessus] of [[rangMax, true], [rangMin, false]]) {
        const v = valeur('temperature_2m', rang);
        const texte = formatTemp(v, { court: true });
        // Pas sous le point de lecture : décalée sur le côté quand il est au même endroit
        const pres = Math.abs(xCentre(rang) - xCentre(curseur)) < 14;
        const x = Math.max(MARGE + 12, Math.min(largeur - MARGE - 12, xCentre(rang) + (pres ? (rang < indices.length / 2 ? 18 : -18) : 0)));
        const yTexte = dessus ? Math.max(haut + 9, yDe(v) - 6) : Math.min(haut + h - 2, yDe(v) + 13);
        ctx.textAlign = 'center';
        ctx.strokeText(texte, x, yTexte);
        ctx.fillStyle = couleurTemperature(v);
        ctx.fillText(texte, x, yTexte);
      }
      ctx.restore();
    }
    return { yDe, champ: 'temperature_2m', couleur: (v) => couleurTemperature(v) ?? c.chaud };
  }

  // Flocon à trois branches, dessiné au trait
  function dessinerFlocon(x, y, rayon) {
    ctx.beginPath();
    for (let k = 0; k < 3; k += 1) {
      const a = Math.PI / 2 + (k * Math.PI) / 3;
      ctx.moveTo(x - Math.cos(a) * rayon, y - Math.sin(a) * rayon);
      ctx.lineTo(x + Math.cos(a) * rayon, y + Math.sin(a) * rayon);
    }
    ctx.stroke();
  }

  // Au-dessus de chaque épisode de neige : un trait sur sa durée, un flocon et ses centimètres
  function dessinerNeige(c, periodes, haut) {
    ctx.save();
    ctx.font = `700 11px ${c.police}`;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.strokeStyle = c.neige;
    ctx.lineCap = 'round';
    let libre = MARGE;
    periodes.forEach((p) => {
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(xBord(p.debut) + 1, haut + BANDE_NEIGE - 2);
      ctx.lineTo(xBord(p.fin + 1) - 1, haut + BANDE_NEIGE - 2);
      ctx.stroke();
      const texte = formatCumulNeige(p.cm);
      const l = ctx.measureText(texte).width + 13;
      const x = Math.max(MARGE, Math.min(largeur - MARGE - l, (xBord(p.debut) + xBord(p.fin + 1) - l) / 2));
      if (x < libre) return; // deux épisodes serrés : le second garde son trait, son cumul est dans le total
      libre = x + l + 6;
      ctx.lineWidth = 1.3;
      dessinerFlocon(x + 4.5, haut + 6, 4.5);
      ctx.fillStyle = c.texte;
      ctx.fillText(texte, x + 13, haut + 10);
    });
    ctx.restore();
  }

  function dessinerPrecipitations(c, y) {
    const total = indices.reduce((somme, _, rang) => somme + (valeur('precipitation', rang) || 0), 0);
    const periodes = neiges();
    const resume = total < 0.05
      ? t('frise.sec')
      : periodes.length
        ? t('frise.total-eau', { pluie: formatPluie(total) })
        : t('frise.total', { valeur: formatPluie(total) });
    legende(c, y, 'precipitations', t('frise.precipitations'), resume);
    const haut = y + LEGENDE + (periodes.length ? BANDE_NEIGE : 0);
    const h = LIGNES.precipitations;
    if (periodes.length) dessinerNeige(c, periodes, y + LEGENDE);
    const plafond = plafondPluie(indices.map((_, rang) => valeur('precipitation', rang)));
    ctx.fillStyle = c.bord;
    ctx.fillRect(MARGE, haut + h - 0.5, largeur - 2 * MARGE, 1);
    indices.forEach((_, rang) => {
      const mm = valeur('precipitation', rang);
      if (!Number.isFinite(mm) || mm <= 0) return;
      const barre = Math.max(2, (Math.min(mm, plafond) / plafond) * h);
      ctx.fillStyle = estNeige(mm, valeur('snowfall', rang)) ? c.neige : c.pluie;
      const l = Math.max(2, pas * 0.68);
      ctx.beginPath();
      ctx.roundRect(xCentre(rang) - l / 2, haut + h - barre, l, barre, [2, 2, 0, 0]);
      ctx.fill();
    });
    // Probabilité en pointillé, de 0 à 100 % sur la hauteur de la ligne
    ctx.save();
    ctx.setLineDash([2, 2.5]);
    ctx.strokeStyle = c.texte2;
    ctx.lineWidth = 1.1;
    ctx.globalAlpha = 0.8;
    courbe('precipitation_probability', (p) => haut + h - (p / 100) * h);
    ctx.stroke();
    ctx.restore();
  }

  function dessinerVent(c, y) {
    const rafales = indices.map((_, rang) => valeur('wind_gusts_10m', rang));
    const moyens = indices.map((_, rang) => valeur('wind_speed_10m', rang));
    const maxRafale = Math.max(...rafales.filter(Number.isFinite));
    legende(c, y, 'vent', t('frise.vent'), Number.isFinite(maxRafale) ? [t('frise.rafales-max', { valeur: formatVent(maxRafale) }), t('frise.max', { valeur: formatVent(maxRafale) })] : '');
    const haut = y + LEGENDE;
    const h = LIGNES.vent;
    const plafond = plafondVent([...rafales, ...moyens]);
    const yDe = (kmh) => haut + h - (kmh / plafond) * h;
    // Même dégradé par paliers que le graphique des balises
    const degrade = ctx.createLinearGradient(0, yDe(0), 0, yDe(plafond));
    PALIERS_VENT.forEach((limite, index) => {
      const bas = index ? PALIERS_VENT[index - 1] : 0;
      if (bas >= plafond) return;
      degrade.addColorStop(bas / plafond, c.vent[index]);
      degrade.addColorStop(Math.min(1, limite / plafond), c.vent[index]);
    });
    if (PALIERS_VENT.at(-1) < plafond) {
      degrade.addColorStop(PALIERS_VENT.at(-1) / plafond, c.vent.at(-1));
      degrade.addColorStop(1, c.vent.at(-1));
    }
    ctx.fillStyle = c.bord;
    ctx.fillRect(MARGE, haut + h - 0.5, largeur - 2 * MARGE, 1);
    // Zone jusqu'aux rafales
    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = degrade;
    ctx.beginPath();
    let ouvert = false;
    let premier = null;
    let dernier = null;
    indices.forEach((_, rang) => {
      const v = Number.isFinite(rafales[rang]) ? rafales[rang] : moyens[rang];
      if (!Number.isFinite(v)) return;
      if (ouvert) ctx.lineTo(xCentre(rang), yDe(v));
      else ctx.moveTo(xCentre(rang), yDe(v));
      ouvert = true;
      premier ??= rang;
      dernier = rang;
    });
    if (ouvert) {
      ctx.lineTo(xCentre(dernier), haut + h);
      ctx.lineTo(xCentre(premier), haut + h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    // Rafales en trait fin, vent moyen en trait épais
    courbe('wind_gusts_10m', yDe);
    ctx.strokeStyle = c.rafale;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    courbe('wind_speed_10m', yDe);
    ctx.strokeStyle = degrade;
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Flèches de direction, groupées pour garder de la place entre elles
    const groupe = [1, 2, 3, 4, 6].find((n) => n * pas >= 24) ?? 6;
    const yFleche = haut + h + FLECHES / 2 + 1;
    for (let debut = 0; debut < indices.length; debut += groupe) {
      const rangs = indices.slice(debut, debut + groupe).map((_, i) => debut + i);
      const direction = directionMoyenne(rangs.map((rang) => valeur('wind_direction_10m', rang)));
      if (direction === null) continue;
      const vitesses = rangs.map((rang) => moyens[rang]).filter(Number.isFinite);
      const moyenne = vitesses.length ? vitesses.reduce((a, b) => a + b, 0) / vitesses.length : 0;
      const x = (xBord(debut) + xBord(Math.min(indices.length, debut + groupe))) / 2;
      ctx.save();
      ctx.translate(x, yFleche);
      ctx.rotate((((direction + 180) % 360) * Math.PI) / 180); // la flèche pointe où va le vent
      ctx.fillStyle = c.vent[palierVent(moyenne)];
      ctx.beginPath();
      ctx.moveTo(0, -5.5);
      ctx.lineTo(4, 3);
      ctx.lineTo(1.1, 1.8);
      ctx.lineTo(1.1, 5.5);
      ctx.lineTo(-1.1, 5.5);
      ctx.lineTo(-1.1, 1.8);
      ctx.lineTo(-4, 3);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    return { yDe, champ: 'wind_speed_10m', couleur: (v) => c.vent[palierVent(v)] };
  }

  function bande(c, y, valeurCase) {
    const haut = y + LEGENDE;
    const h = LIGNES.orage;
    ctx.fillStyle = c.bord;
    ctx.globalAlpha = 0.45;
    ctx.beginPath();
    ctx.roundRect(MARGE, haut, largeur - 2 * MARGE, h, 3);
    ctx.fill();
    ctx.globalAlpha = 1;
    indices.forEach((_, rang) => {
      const remplissage = valeurCase(rang);
      if (!remplissage) return;
      ctx.globalAlpha = remplissage.opacite ?? 1;
      ctx.fillStyle = remplissage.couleur;
      ctx.beginPath();
      ctx.roundRect(xBord(rang) + 0.5, haut, Math.max(1, pas - 1), h, 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
  }

  function dessinerOrage(c, y) {
    const niveaux = indices.map((_, rang) => niveauOrage(valeur('cape', rang), valeur('weather_code', rang)));
    const pire = Math.max(0, ...niveaux);
    legende(c, y, 'orage', t('frise.orage'), t(NIVEAUX_ORAGE[pire]));
    bande(c, y, (rang) => (niveaux[rang] ? { couleur: c.orage[niveaux[rang]] } : null));
  }

  function dessinerNuages(c, y) {
    const ext = extremes('cloud_cover_low');
    legende(c, y, 'nuages', t('frise.nuages'), ext ? t('frise.max', { valeur: pourcent(ext.max) }) : '');
    bande(c, y, (rang) => {
      const p = valeur('cloud_cover_low', rang);
      return Number.isFinite(p) && p >= 5 ? { couleur: c.texte2, opacite: 0.15 + (p / 100) * 0.75 } : null;
    });
  }

  function dessinerIsotherme(c, y) {
    const ext = extremes('freezing_level_height');
    const resume = ext
      ? Math.round(ext.min / 50) === Math.round(ext.max / 50)
        ? formatAltitude(ext.min, { pas: 50 })
        : t('frise.entre', { min: formatAltitude(ext.min, { pas: 50 }), max: formatAltitude(ext.max, { pas: 50 }) })
      : '';
    legende(c, y, 'isotherme', t('frise.isotherme'), resume);
    const haut = y + LEGENDE;
    const h = LIGNES.isotherme;
    const valeurs = indices.map((_, rang) => versAltitude(valeur('freezing_level_height', rang)));
    const lieu = Number.isFinite(elevation) ? versAltitude(elevation) : null;
    const bornes = bornesEchelle(valeurs, { pas: imperial() ? 1000 : 250, ecartMin: imperial() ? 2000 : 500, inclure: lieu === null ? [] : [lieu] });
    if (!bornes) return null;
    const yDe = (m) => haut + h - ((versAltitude(m) - bornes.bas) / (bornes.haut - bornes.bas)) * h;
    if (lieu !== null) {
      const yLieu = Math.round(yDe(elevation)) + 0.5;
      // Gel au lieu : l'isotherme passe sous son altitude
      ctx.save();
      ctx.fillStyle = c.iso;
      ctx.globalAlpha = 0.2;
      indices.forEach((_, rang) => {
        const iso = valeur('freezing_level_height', rang);
        if (Number.isFinite(iso) && iso < elevation) ctx.fillRect(xBord(rang), yLieu, pas, yDe(iso) - yLieu);
      });
      ctx.restore();
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = c.texte2;
      ctx.globalAlpha = 0.8;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(MARGE, yLieu);
      ctx.lineTo(largeur - MARGE, yLieu);
      ctx.stroke();
      ctx.restore();
      ctx.font = `500 9.5px ${c.police}`;
      ctx.textAlign = 'left';
      ctx.fillStyle = c.texte2;
      const etiquette = t('frise.lieu', { altitude: formatAltitude(elevation, { pas: 10 }) });
      // Sous la ligne si elle est en haut du tracé, au-dessus sinon
      ctx.textBaseline = yLieu - haut < 12 ? 'top' : 'bottom';
      ctx.fillText(etiquette, MARGE + 2, yLieu + (yLieu - haut < 12 ? 2 : -2));
    }
    courbe('freezing_level_height', yDe);
    ctx.strokeStyle = c.iso;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    return { yDe, champ: 'freezing_level_height', couleur: () => c.iso };
  }

  const DESSINS = {
    temperature: dessinerTemperature,
    precipitations: dessinerPrecipitations,
    vent: dessinerVent,
    orage: dessinerOrage,
    nuages: dessinerNuages,
    isotherme: dessinerIsotherme,
  };

  function etiquetteHeure(heure) {
    return t('bg.heure', { h: Number(heure.slice(11, 13)) });
  }

  function dessinerAxe(c, y) {
    ctx.font = `500 10px ${c.police}`;
    const largeurTexte = ctx.measureText(etiquetteHeure('T22')).width + 8;
    const groupe = [1, 2, 3, 4, 6].find((n) => n * pas >= largeurTexte) ?? 6;
    const heures = donnees.time;
    const jours = new Set(changementsDeJour(heures, indices));
    const heureLue = heures[indices[curseur]];
    const texteLu = `${nomJour(new Date(`${heureLue.slice(0, 10)}T12:00:00`), 'short')} ${etiquetteHeure(heureLue)}`;
    ctx.font = `700 10px ${c.police}`;
    const largeurLue = ctx.measureText(texteLu).width + 12;
    const xLu = Math.min(largeur - MARGE - largeurLue / 2, Math.max(MARGE + largeurLue / 2, xCentre(curseur)));
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'center';
    indices.forEach((index, rang) => {
      const heure = Number(heures[index].slice(11, 13));
      const nouveauJour = jours.has(index);
      if (!nouveauJour && heure % groupe) return;
      const x = xBord(rang);
      if (x < MARGE + 10 || x > largeur - MARGE - 10) return;
      if (Math.abs(x - xLu) < largeurLue / 2 + 14) return;
      ctx.fillStyle = nouveauJour ? c.texte : c.texte2;
      ctx.font = `${nouveauJour ? 700 : 500} 10px ${c.police}`;
      const texte = nouveauJour ? nomJour(new Date(`${heures[index].slice(0, 10)}T12:00:00`), 'short') : etiquetteHeure(heures[index]);
      ctx.fillText(texte, Math.min(largeur - MARGE - 12, Math.max(MARGE + 12, x)), y + 13);
      ctx.fillStyle = c.bord;
      ctx.fillRect(Math.round(x), y, 1, 4);
    });
    // Minuit : un trait sur toute la hauteur
    ctx.save();
    ctx.strokeStyle = c.texte2;
    ctx.globalAlpha = 0.35;
    ctx.setLineDash([2, 3]);
    jours.forEach((index) => {
      traitVertical(Math.round(xBord(indices.indexOf(index))) + 0.5);
    });
    ctx.restore();
    ctx.fillStyle = c.accent;
    ctx.beginPath();
    ctx.roundRect(xLu - largeurLue / 2, y + 2, largeurLue, AXE - 3, 7);
    ctx.fill();
    ctx.fillStyle = c.accentTexte;
    ctx.font = `700 10px ${c.police}`;
    ctx.textAlign = 'center';
    ctx.fillText(texteLu, xLu, y + 13);
  }

  function dessiner() {
    if (!largeur || !donnees || !indices.length) return;
    ctx.clearRect(0, 0, largeur, hauteur);
    const c = couleurs();
    pas = (largeur - 2 * MARGE) / indices.length;
    lues = valeursLues(c);

    // Colonne de l'heure lue
    ctx.fillStyle = c.accent;
    ctx.globalAlpha = 0.12;
    tranches().forEach(([haut, bas]) => ctx.fillRect(xBord(curseur), haut, pas, bas - haut));
    ctx.globalAlpha = 1;

    let y = MARGE;
    const points = [];
    affichees().forEach((id) => {
      const repere = DESSINS[id](c, y);
      if (repere) points.push(repere);
      y += hauteurLigne(id) + ECART;
    });
    dessinerAxe(c, hauteur - AXE);

    // Curseur sur tous les tracés, avec un point sur chaque courbe
    const x = Math.round(xCentre(curseur)) + 0.5;
    ctx.strokeStyle = c.texte;
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 1;
    traitVertical(x);
    ctx.globalAlpha = 1;
    points.forEach(({ yDe, champ, couleur }) => {
      const v = valeur(champ, curseur);
      if (!Number.isFinite(v)) return;
      ctx.beginPath();
      ctx.arc(x, yDe(v), 4, 0, Math.PI * 2);
      ctx.fillStyle = couleur(v);
      ctx.strokeStyle = c.surface;
      ctx.lineWidth = 2;
      ctx.fill();
      ctx.stroke();
    });
  }

  // --- Lecture de l'heure touchée ---
  function valeursLues(c) {
    const v = (champ) => valeur(champ, curseur);
    const lu = {};
    const temperature = v('temperature_2m');
    if (Number.isFinite(temperature)) lu.temperature = { texte: formatTemp(temperature) };
    const mm = v('precipitation');
    if (Number.isFinite(mm)) {
      let texte = mm <= 0 ? t('frise.sec') : estNeige(mm, v('snowfall')) ? formatNeige(v('snowfall')) : formatPluie(mm);
      const proba = v('precipitation_probability');
      if (Number.isFinite(proba)) texte += ` · ${pourcent(proba)}`;
      lu.precipitations = { texte };
    }
    const moyen = v('wind_speed_10m');
    if (Number.isFinite(moyen)) {
      let texte = formatVent(moyen);
      const direction = v('wind_direction_10m');
      const rafale = v('wind_gusts_10m');
      if (Number.isFinite(direction)) texte += ` ${pointCardinal(direction)}`;
      if (Number.isFinite(rafale)) texte += ` · ${t('frise.raf', { valeur: formatVent(rafale) })}`;
      lu.vent = { texte };
    }
    if (Number.isFinite(v('cape')) || Number.isFinite(v('weather_code'))) {
      const niveau = niveauOrage(v('cape'), v('weather_code'));
      lu.orage = { texte: t(NIVEAUX_ORAGE[niveau]), couleur: niveau === 3 ? c?.orage[3] : null };
    }
    if (Number.isFinite(v('cloud_cover_low'))) lu.nuages = { texte: pourcent(v('cloud_cover_low')) };
    if (Number.isFinite(v('freezing_level_height'))) lu.isotherme = { texte: formatAltitude(v('freezing_level_height'), { pas: 50 }) };
    return lu;
  }

  // Phrase lue par les lecteurs d'écran : à l'œil, tout est sur la frise
  function afficherLecture() {
    if (!donnees || !indices.length) {
      lecture.textContent = '';
      return;
    }
    const heure = donnees.time[indices[curseur]];
    const jour = nomJour(new Date(`${heure.slice(0, 10)}T12:00:00`), 'long');
    const valeurs = valeursLues();
    const morceaux = affichees().filter((id) => valeurs[id]).map((id) => `${t(`frise.${id}`)} ${valeurs[id].texte}`);
    lecture.textContent = [t('frise.heure-lue', { jour, heure: etiquetteHeure(heure) }), ...morceaux].join('. ');
  }

  // Neige des heures montrées, en clair : « 18 cm de neige · 6h à 16h »
  function majNeige() {
    const periodes = visibles.includes('precipitations') ? neiges() : [];
    ligneNeige.hidden = !periodes.length;
    ligneNeige.replaceChildren();
    if (!periodes.length) return;
    const heures = indices.map((index) => donnees.time[index]);
    const debut = heures[periodes[0].debut];
    const fin = heures[periodes.at(-1).fin];
    const moment = (heure) => (heure.slice(0, 10) === heures[0].slice(0, 10) ? '' : `${nomJour(new Date(`${heure.slice(0, 10)}T12:00:00`), 'short')} `) + etiquetteHeure(heure);
    const cumul = document.createElement('strong');
    cumul.textContent = t('frise.neige-cumul', { neige: formatCumulNeige(cumulNeige(donnees.snowfall, indices)) });
    const quand = document.createElement('span');
    quand.textContent = debut === fin ? t('frise.neige-vers', { heure: moment(debut) }) : t('frise.neige-periode', { debut: moment(debut), fin: moment(fin) });
    ligneNeige.append(creerFlocon(), cumul, quand);
  }

  function majNote() {
    const lignes = affichees();
    legendeOrage.hidden = !lignes.includes('orage');
    legendeOrage.replaceChildren();
    if (!legendeOrage.hidden) {
      const titre = document.createElement('span');
      titre.textContent = t('frise.legende-orage');
      legendeOrage.appendChild(titre);
      [1, 2, 3].forEach((niveau) => {
        const entree = document.createElement('span');
        entree.className = `frise-legende-niveau niveau-${niveau}`;
        entree.textContent = t(NIVEAUX_ORAGE[niveau]);
        legendeOrage.appendChild(entree);
      });
    }
    const textes = [];
    if (lignes.includes('orage')) textes.push(t('frise.note-orage'));
    textes.push(t('frise.note'));
    note.textContent = textes.join(' ');
    note.hidden = false;
  }

  function redimensionner() {
    largeur = canvas.clientWidth;
    hauteur = canvas.clientHeight;
    if (!largeur) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(largeur * ratio);
    canvas.height = Math.round(hauteur * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    dessiner();
  }

  function rendre() {
    section.hidden = !donnees || !indices.length;
    if (section.hidden) return;
    canvas.style.height = `${hauteurTotale()}px`;
    curseur = Math.max(0, Math.min(indices.length - 1, curseur));
    redimensionner();
    afficherLecture();
    majNeige();
    majNote();
  }

  function placer(rang, depuisUtilisateur = true) {
    if (!indices.length || rang === curseur) return;
    curseur = Math.max(0, Math.min(indices.length - 1, rang));
    dessiner();
    afficherLecture();
    if (depuisUtilisateur) onHeure(indices[curseur]);
  }

  const rangProche = (clientX) => {
    const { left } = canvas.getBoundingClientRect();
    return Math.floor((clientX - left - MARGE) / pas);
  };
  // Au doigt, la lecture ne se place pas dès qu'on pose le doigt : faire défiler la page en partant de la frise la
  // déplaçait (retour du propriétaire du 4 décembre 2026). Un toucher bref la place ; un glissé surtout horizontal
  // la promène ; un glissé vertical fait défiler la page (`touch-action: pan-y`) sans y toucher. La souris lit au survol.
  let doigt = null; // { x, y, lecture }
  canvas.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'touch') {
      doigt = { x: event.clientX, y: event.clientY, lecture: false };
      return;
    }
    placer(rangProche(event.clientX));
  });
  canvas.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'touch') {
      placer(rangProche(event.clientX));
      return;
    }
    if (!doigt) return;
    if (!doigt.lecture) {
      const dx = Math.abs(event.clientX - doigt.x);
      const dy = Math.abs(event.clientY - doigt.y);
      if (dx < 8 || dx < dy * 1.3) return;
      doigt.lecture = true;
    }
    placer(rangProche(event.clientX));
  });
  canvas.addEventListener('pointerup', (event) => {
    if (event.pointerType !== 'touch' || !doigt) return;
    const bref = !doigt.lecture && Math.hypot(event.clientX - doigt.x, event.clientY - doigt.y) < 10;
    doigt = null;
    if (bref) placer(rangProche(event.clientX));
  });
  // La page défile : le navigateur reprend le geste, la lecture ne bouge pas
  canvas.addEventListener('pointercancel', () => { doigt = null; });
  canvas.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const cible = { ArrowLeft: curseur - 1, ArrowRight: curseur + 1, Home: 0, End: indices.length - 1 }[event.key];
    placer(cible);
  });

  new ResizeObserver(redimensionner).observe(canvas);
  new MutationObserver(dessiner).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-accent'] });

  return {
    element: section,
    // `hourly` : prévisions horaires d'Open-Meteo ; `rangs` : leurs indices à montrer
    definir({ hourly, rangs, altitude = null, garderHeure = false }) {
      const heureGardee = garderHeure && donnees ? donnees.time[indices[curseur]] : null;
      donnees = hourly || null;
      indices = Array.isArray(rangs) ? rangs : [];
      elevation = Number.isFinite(altitude) ? altitude : null;
      const retrouve = heureGardee ? indices.findIndex((index) => donnees.time[index] === heureGardee) : -1;
      curseur = retrouve >= 0 ? retrouve : 0;
      if (zoneChoix) construireChoix();
      rendre();
    },
    // Place la lecture sur une heure donnée (indice dans `hourly`), sans prévenir en retour
    placerHeure(index) {
      const rang = indices.indexOf(index);
      if (rang >= 0) placer(rang, false);
    },
    heureLue: () => (indices.length ? indices[curseur] : null),
  };
}
