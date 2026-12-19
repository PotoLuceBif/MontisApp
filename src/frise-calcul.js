// Calculs de la frise météo : niveaux, échelles et fenêtre d'heures. Sans DOM, testés.

// Codes WMO d'un orage annoncé par le modèle
const CODES_ORAGE = new Set([95, 96, 99]);

// CAPE en J/kg : énergie disponible pour une convection. Ce n'est pas une probabilité d'orage,
// d'où les mots « instabilité » tant que le modèle n'annonce pas l'orage lui-même.
export const SEUILS_CAPE = [300, 1000];

// 0 : rien à signaler, 1 : instabilité modérée, 2 : instabilité forte, 3 : orage prévu
export function niveauOrage(cape, code) {
  if (CODES_ORAGE.has(code)) return 3;
  if (!Number.isFinite(cape)) return 0;
  if (cape >= SEUILS_CAPE[1]) return 2;
  if (cape >= SEUILS_CAPE[0]) return 1;
  return 0;
}

// Heures à montrer : les 24 prochaines, ou le jour choisi à partir de `debut`.
// Les heures d'Open-Meteo (« 2026-11-06T14:00 ») sont à l'heure du lieu : on compare des textes.
export function indicesHeures(heures, debut, date = null, nombre = 24) {
  if (!Array.isArray(heures)) return [];
  if (date) {
    const indices = [];
    heures.forEach((valeur, index) => {
      if (valeur.startsWith(`${date}T`) && valeur >= debut) indices.push(index);
    });
    return indices;
  }
  const premier = heures.findIndex((valeur) => valeur >= debut);
  if (premier < 0) return [];
  return Array.from({ length: Math.min(nombre, heures.length - premier) }, (_, decalage) => premier + decalage);
}

// Bornes rondes d'une échelle : `pas` arrondit, `ecartMin` évite d'exagérer une petite variation
export function bornesEchelle(valeurs, { pas = 1, ecartMin = 0, inclure = [] } = {}) {
  const nombres = [...valeurs, ...inclure].filter(Number.isFinite);
  if (!nombres.length) return null;
  let bas = Math.floor(Math.min(...nombres) / pas) * pas;
  let haut = Math.ceil(Math.max(...nombres) / pas) * pas;
  if (haut - bas < ecartMin) {
    const centre = (bas + haut) / 2;
    bas = Math.floor((centre - ecartMin / 2) / pas) * pas;
    haut = Math.ceil((centre + ecartMin / 2) / pas) * pas;
  }
  if (haut === bas) haut = bas + pas;
  return { bas, haut };
}

// Plafond des précipitations : au moins 2 mm par heure, pour qu'une bruine reste une petite barre
export function plafondPluie(valeurs) {
  const maximum = Math.max(0, ...valeurs.filter(Number.isFinite));
  return Math.max(2, Math.ceil(maximum));
}

// Plafond du vent en km/h : au moins 30, arrondi à la dizaine
export function plafondVent(valeurs) {
  const maximum = Math.max(0, ...valeurs.filter(Number.isFinite));
  return Math.max(30, Math.ceil(maximum / 10) * 10);
}

// Neige plutôt que pluie : plus de la moitié de l'eau tombe en neige (1 cm de neige ≈ 0,7 mm d'eau)
export function estNeige(precipitation, chuteNeige) {
  if (!Number.isFinite(precipitation) || precipitation <= 0 || !Number.isFinite(chuteNeige)) return false;
  return chuteNeige * 0.7 >= precipitation / 2;
}

// Neige qui tombe sur les heures montrées, en cm. La part de neige vient du modèle (température de l'air en altitude
// et au sol) : plus juste qu'un seuil fixe à 0 ou 2 °C, la neige tombant parfois à +2 et la pluie à −1.
export function cumulNeige(chutes, indices) {
  return indices.reduce((somme, index) => somme + (chutes?.[index] > 0 ? chutes[index] : 0), 0);
}

// Épisodes de neige : rangs du début et de la fin dans `indices`, et leur cumul. Deux heures sans neige au plus ne
// coupent pas un épisode ; moins d'un millimètre en tout ne compte pas
export function periodesNeige(chutes, indices) {
  const periodes = [];
  indices.forEach((index, rang) => {
    const cm = chutes?.[index];
    if (!(cm > 0)) return;
    const derniere = periodes.at(-1);
    if (derniere && rang - derniere.fin <= 3) {
      derniere.fin = rang;
      derniere.cm += cm;
    } else periodes.push({ debut: rang, fin: rang, cm });
  });
  return periodes.filter((p) => p.cm >= 0.1);
}

// Indices où la frise change de jour (minuit), pour les séparer
export function changementsDeJour(heures, indices) {
  return indices.filter((index, rang) => rang > 0 && heures[index].slice(0, 10) !== heures[indices[rang - 1]].slice(0, 10));
}

// Moyenne de directions par composantes : 350° et 10° donnent 0°, pas 180°
export function directionMoyenne(directions) {
  let x = 0;
  let y = 0;
  directions.forEach((direction) => {
    if (!Number.isFinite(direction)) return;
    x += Math.sin((direction * Math.PI) / 180);
    y += Math.cos((direction * Math.PI) / 180);
  });
  if (Math.abs(x) < 1e-9 && Math.abs(y) < 1e-9) return null;
  const angle = ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360;
  return angle > 360 - 1e-9 ? 0 : angle;
}

// Couleur d'une température (°C), pour la lire d'un coup d'œil (demande du propriétaire du 4 décembre 2026) : bleu
// sous 0 °C, de plus en plus foncé quand il fait plus froid ; bleu clair jusqu'à 5 ; jaune de 5 à 15 ; orange de 15 à
// 20 ; rouge au-dessus, plus sombre au-delà de 30. Fondu doux autour de chaque seuil. Rend « rgb(r, g, b) »
const PALIERS_TEMPERATURE = [
  [-20, [30, 58, 138]],
  [-10, [37, 99, 235]],
  [-0.5, [59, 130, 246]],
  [0.5, [125, 211, 252]],
  [4.5, [125, 211, 252]],
  [5.5, [250, 204, 21]],
  [14.5, [250, 204, 21]],
  [15.5, [251, 146, 60]],
  [19.5, [251, 146, 60]],
  [20.5, [239, 68, 68]],
  [30, [239, 68, 68]],
  [38, [185, 28, 28]],
];
export function couleurTemperature(celsius) {
  if (!Number.isFinite(celsius)) return null;
  const p = PALIERS_TEMPERATURE;
  if (celsius <= p[0][0]) return `rgb(${p[0][1].join(', ')})`;
  for (let i = 1; i < p.length; i += 1) {
    if (celsius <= p[i][0]) {
      const [t0, c0] = p[i - 1];
      const [t1, c1] = p[i];
      const f = (celsius - t0) / (t1 - t0);
      return `rgb(${c0.map((v, k) => Math.round(v + (c1[k] - v) * f)).join(', ')})`;
    }
  }
  return `rgb(${p[p.length - 1][1].join(', ')})`;
}
