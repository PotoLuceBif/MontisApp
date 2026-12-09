// Onglet Météo de la fiche d'une station (9 décembre 2026, demande du propriétaire) : temps du moment, 24 prochaines
// heures en frise, raccourci vers Météo › Conditions locales. Visite ou non : la visite continue derrière Météo.
import { creerIconeMeteo, descriptionMeteo } from './meteo-icone.js';
import { CHAMPS_FRISE, creerFrise } from './meteo-frise.js';
import { indicesHeures } from './frise-calcul.js';
import { codeCardinal } from './vent-calcul.js';
import { formatAltitude, formatNeige, formatTemp, formatVent } from './unites.js';
import { requete, messageErreur } from './requete.js';
import { t } from './i18n.js';
import { ecrire } from './reglages.js';

const API_PREVISIONS = 'https://api.open-meteo.com/v1/forecast';
const DUREE_CACHE_MS = 10 * 60 * 1000;
const cache = new Map();
const cardinal = (degres) => t(`cardinal.${codeCardinal(degres)}`);

export async function chargerMeteoStation([lng, lat]) {
  const cle = `${lng.toFixed(3)},${lat.toFixed(3)}`;
  const enCache = cache.get(cle);
  if (enCache && Date.now() - enCache.heure < DUREE_CACHE_MS) return enCache.donnees;
  const params = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lng.toFixed(4),
    current: 'temperature_2m,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m',
    hourly: CHAMPS_FRISE.join(','),
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max,snowfall_sum,uv_index_max',
    forecast_days: '2',
    timezone: 'auto',
  });
  const reponse = await requete(`${API_PREVISIONS}?${params}`);
  if (reponse.status === 429) throw Object.assign(new Error('limite'), { limite: true });
  const donnees = await reponse.json().catch(() => null);
  if (!reponse.ok || !donnees?.current || !Number.isFinite(donnees.current.temperature_2m)) throw new Error(`HTTP ${reponse.status}`);
  cache.set(cle, { heure: Date.now(), donnees });
  return donnees;
}

const div = (classe, texte) => {
  const e = document.createElement('div');
  e.className = classe;
  if (texte != null) e.textContent = texte;
  return e;
};

export function messageMeteoStation(erreur) {
  return erreur?.limite ? t('point.meteo-limite') : `${t('point.meteo-erreur')} ${messageErreur(erreur)}`.trim();
}

// `surPrevisions` : ouvre Météo › Conditions locales sur la station
export function creerBlocMeteoStation(meteo, { surPrevisions }) {
  const bloc = div('station-meteo');
  const actuel = meteo.current;
  const jour = meteo.daily || {};

  const principal = div('point-principal');
  principal.append(creerIconeMeteo(actuel.weather_code), document.createTextNode(`${formatTemp(actuel.temperature_2m)} · ${descriptionMeteo(actuel.weather_code)}`));
  const resume = div('station-meteo-resume');
  resume.append(principal);
  const details = [];
  const min = jour.temperature_2m_min?.[0];
  const max = jour.temperature_2m_max?.[0];
  if (Number.isFinite(min) && Number.isFinite(max)) details.push(t('point.min-max', { min: formatTemp(min, { court: true }), max: formatTemp(max, { court: true }) }));
  const pluie = jour.precipitation_probability_max?.[0];
  if (Number.isFinite(pluie)) details.push(t('point.pluie', { valeur: pluie }));
  const neige = jour.snowfall_sum?.[0];
  if (Number.isFinite(neige) && neige >= 0.5) details.push(t('station-meteo.neige', { neige: formatNeige(Math.round(neige)) }));
  if (details.length) resume.append(div('point-detail', details.join(' · ')));
  if (Number.isFinite(actuel.wind_speed_10m)) {
    resume.append(div('point-detail', t('point.vent', {
      direction: Number.isFinite(actuel.wind_direction_10m) ? cardinal(actuel.wind_direction_10m) : '—',
      vitesse: formatVent(actuel.wind_speed_10m),
      rafales: Number.isFinite(actuel.wind_gusts_10m) ? formatVent(actuel.wind_gusts_10m) : '—',
    })));
  }
  const montagne = [];
  const heures = meteo.hourly?.time || [];
  const maintenant = typeof actuel.time === 'string' ? `${actuel.time.slice(0, 13)}:00` : null;
  const iso = meteo.hourly?.freezing_level_height?.[heures.indexOf(maintenant)];
  if (Number.isFinite(iso)) montagne.push(t('point.isotherme', { altitude: formatAltitude(iso, { pas: 50 }) }));
  const uv = jour.uv_index_max?.[0];
  if (Number.isFinite(uv)) montagne.push(t('point.uv', { valeur: Math.round(uv) }));
  if (montagne.length) resume.append(div('point-detail', montagne.join(' · ')));
  if (Number.isFinite(meteo.elevation)) resume.append(div('point-detail', t('station-meteo.altitude', { altitude: formatAltitude(meteo.elevation) })));
  bloc.append(resume);

  if (maintenant && heures.length) {
    const frise = creerFrise({ lignes: ['temperature', 'precipitations', 'vent', 'orage'], choix: false });
    const section = document.createElement('section');
    section.className = 'point-frise';
    const titre = document.createElement('h4');
    titre.textContent = t('meteo.24h');
    section.append(titre, frise.element);
    bloc.append(section);
    frise.definir({ hourly: meteo.hourly, rangs: indicesHeures(heures, maintenant), altitude: meteo.elevation });
  }

  const bouton = document.createElement('button');
  bouton.type = 'button';
  bouton.className = 'point-lien';
  bouton.innerHTML = `
    <svg class="point-lien-icone" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 5-6"/></svg>
    <span></span>
    <svg class="point-lien-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>`;
  bouton.querySelector('span').textContent = t('point.previsions');
  bouton.addEventListener('click', surPrevisions);
  bloc.append(bouton);
  return bloc;
}

// Météo › Conditions locales sur ce lieu ; la croix de Météo appelle `retour`
export function ouvrirMeteoLieu([longitude, latitude], retour) {
  const lieu = { longitude, latitude };
  ecrire('meteo-position', lieu);
  window.dispatchEvent(new CustomEvent('montis:meteo-ici', { detail: lieu }));
  window.dispatchEvent(new CustomEvent('montis:ouvrir-module', { detail: { categorie: 'meteo', module: 'meteo-locale', retour } }));
}
