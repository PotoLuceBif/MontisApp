// Onglet Météo de la fiche d'une station (9 décembre 2026, demande du propriétaire) : temps du moment, 24 prochaines
// heures en frise, puis les 5 jours. Tout reste dans la fiche (13 décembre 2026) : sur téléphone, ouvrir Météo par-dessus
// faisait deux fenêtres empilées, et la fiche se perdait derrière.
import { creerIconeMeteo, descriptionMeteo } from './meteo-icone.js';
import { CHAMPS_FRISE, creerFrise } from './meteo-frise.js';
import { indicesHeures } from './frise-calcul.js';
import { codeCardinal } from './vent-calcul.js';
import { formatAltitude, formatNeige, formatTemp, formatVent } from './unites.js';
import { requete, messageErreur } from './requete.js';
import { formatDate, t } from './i18n.js';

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
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,snowfall_sum,wind_gusts_10m_max,uv_index_max',
    forecast_days: '6',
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

export function creerBlocMeteoStation(meteo) {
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

  const jours = creerJours(meteo.daily);
  if (jours) bloc.append(jours);
  return bloc;
}

// Les 5 jours, une ligne chacun : jour, temps, mini et maxi, pluie ou neige, rafales
function creerJours(jour) {
  const dates = jour?.time;
  if (!Array.isArray(dates) || dates.length < 2) return null;
  const section = document.createElement('section');
  section.className = 'point-frise station-meteo-jours';
  const titre = document.createElement('h4');
  titre.textContent = t('station-meteo.jours');
  section.append(titre);
  const liste = div('station-meteo-liste');
  dates.slice(0, 6).forEach((date, i) => {
    const ligne = div('station-meteo-jour');
    const nom = div('station-meteo-nom', i === 0 ? t('jour.auj-court') : i === 1 ? t('jour.dem-court') : formatDate(`${date}T12:00:00Z`, { weekday: 'short', day: 'numeric', timeZone: 'UTC' }));
    const icone = creerIconeMeteo(jour.weather_code?.[i]);
    const min = jour.temperature_2m_min?.[i];
    const max = jour.temperature_2m_max?.[i];
    const temp = div('station-meteo-temp', Number.isFinite(min) && Number.isFinite(max) ? `${formatTemp(min, { court: true })} / ${formatTemp(max, { court: true })}` : '—');
    const neige = jour.snowfall_sum?.[i];
    const pluie = jour.precipitation_probability_max?.[i];
    const eau = div('station-meteo-eau', Number.isFinite(neige) && neige >= 0.5
      ? formatNeige(Math.round(neige))
      : Number.isFinite(pluie) ? `${pluie} %` : '');
    if (Number.isFinite(neige) && neige >= 0.5) eau.classList.add('neige');
    const rafales = jour.wind_gusts_10m_max?.[i];
    const vent = div('station-meteo-vent', Number.isFinite(rafales) ? formatVent(rafales) : '');
    ligne.title = descriptionMeteo(jour.weather_code?.[i]);
    ligne.append(nom, icone, temp, eau, vent);
    liste.append(ligne);
  });
  section.append(liste, div('station-meteo-legende', t('station-meteo.legende-jours')));
  return section;
}

