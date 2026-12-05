// « Pluie dans l'heure » (4 décembre 2026, demande du propriétaire) : la pluie des deux prochaines heures, quart
// d'heure par quart d'heure (Open-Meteo, `minutely_15` : modèles régionaux en Europe), et une phrase qui la résume.
// Calculs purs, testés.

// Intensité d'un quart d'heure, d'après la pluie tombée (mm en 15 min, ramenée à l'heure)
export const SEUIL_SEC = 0.05; // mm en 15 min : en dessous, rien qu'on sente
export function intensite(mm15) {
  if (!(mm15 >= SEUIL_SEC)) return 'sec';
  const parHeure = mm15 * 4;
  if (parHeure < 1) return 'faible';
  if (parHeure < 4) return 'moderee';
  return 'forte';
}

// Quarts d'heure à venir (le quart d'heure en cours compris), au plus `nombre`, à partir de la réponse d'Open-Meteo
// ({ minutely_15: { time[], precipitation[], snowfall[] } }, heures en temps universel : `timezone=GMT`)
export function quartsAVenir(reponse, maintenant = Date.now(), nombre = 8) {
  const m = reponse?.minutely_15;
  if (!m || !Array.isArray(m.time)) return [];
  const quarts = [];
  for (let k = 0; k < m.time.length && quarts.length < nombre; k += 1) {
    const debut = Date.parse(`${m.time[k]}Z`);
    if (!Number.isFinite(debut) || debut + 15 * 60000 <= maintenant) continue;
    const mm = Number(m.precipitation?.[k]);
    const neige = Number(m.snowfall?.[k]);
    quarts.push({
      debut,
      mm: Number.isFinite(mm) ? mm : 0,
      neige: Number.isFinite(neige) && neige > 0 && neige * 0.7 >= (Number.isFinite(mm) ? mm : 0) * 0.5,
      intensite: intensite(mm),
    });
  }
  return quarts;
}

// Phrase qui résume les quarts d'heure : { cle, variables } pour i18n (`pluie-heure.*`), `heure` : instant en ms
// - rien : « Pas de pluie prévue dans les deux prochaines heures »
// - maintenant, jusqu'à une heure : « Pluie faible jusqu'à 15h30 » ; ou « … pendant encore au moins deux heures »
// - plus tard : « Sec jusqu'à 15h30, puis pluie modérée »
const RANG = { sec: 0, faible: 1, moderee: 2, forte: 3 };
export function resumePluie(quarts) {
  if (!quarts.length) return null;
  const mouille = quarts.map((q) => q.intensite !== 'sec');
  const plusForte = (liste) => liste.reduce((max, q) => (RANG[q.intensite] > RANG[max] ? q.intensite : max), 'faible');
  const sorte = (liste) => (liste.filter((q) => q.intensite !== 'sec').every((q) => q.neige) ? 'neige' : 'pluie');
  if (!mouille.some(Boolean)) return { cle: 'pluie-heure.rien', variables: {} };
  if (mouille[0]) {
    const fin = mouille.indexOf(false);
    const averse = fin < 0 ? quarts : quarts.slice(0, fin);
    const variables = { sorte: sorte(averse), intensite: plusForte(averse) };
    if (fin < 0) return { cle: 'pluie-heure.continue', variables };
    return { cle: 'pluie-heure.jusqua', variables: { ...variables, heure: quarts[fin].debut } };
  }
  const debut = mouille.indexOf(true);
  const suite = quarts.slice(debut);
  const finSuite = suite.findIndex((q) => q.intensite === 'sec');
  const averse = finSuite < 0 ? suite : suite.slice(0, finSuite);
  return { cle: 'pluie-heure.puis', variables: { heure: quarts[debut].debut, sorte: sorte(averse), intensite: plusForte(averse) } };
}

// Hauteur d'une barre de la frise (0 à 1) : échelle racine, pour qu'une pluie faible se voie à côté d'une forte
export const hauteurBarre = (mm15) => (mm15 >= SEUIL_SEC ? Math.min(1, 0.18 + Math.sqrt((mm15 * 4) / 8) * 0.82) : 0);
