// Globe jour et nuit au dézoom (demande du propriétaire du 12 novembre 2026, à la manière de Plans d'Apple) :
// image du jour avec relief et fonds marins, et lumières des villes la nuit, mélangées selon le soleil réel.
// Images de la NASA (GIBS, domaine public, sans clé), jusqu'au zoom 8. La couche s'efface en zoomant,
// pour laisser la carte. L'heure du mélange avance toutes les dix minutes.
import { addProtocol } from 'maplibre-gl';
import { REPERE_CALQUES } from './style-montis.js';
import { couleurCalotte, melangerTuile, pointSubsolaire } from './globe-nuit-calcul.js';
import { enModeFrise, instantEspace, pleinJour } from './heure-espace.js';

const PROTOCOLE = 'montis-globe';
const SOURCE = 'globe-jour-nuit';
const GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best';
const JOUR = `${GIBS}/BlueMarble_ShadedRelief_Bathymetry/default/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg`;
const NUIT = `${GIBS}/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png`;
// Entre le globe et la carte de montagne, le fond Montis est presque vide (papier blanc et routes) :
// l'image reste pleine jusqu'au zoom 6 et ne s'efface qu'une fois forêts et relief lisibles
const ZOOM_PLEIN = 6; // jusqu'ici, l'image seule
const ZOOM_FIN = 8.5; // au-delà, la carte seule
const PAS_HEURE = 10 * 60 * 1000;
const TUILES_GARDEES = 96;

const CALOTTES = 'globe-calottes';
const SECTEURS = 48; // tranches de longitude d'une calotte, chacune à la couleur du bord de l'image

// Deux bandes au bord du monde, que MapLibre étire jusqu'aux pôles
// `instant` null : plein jour
function calottes(instant) {
  const soleil = instant === null ? null : pointSubsolaire(new Date(instant));
  const pas = 360 / SECTEURS;
  const features = [];
  for (const nord of [true, false]) {
    const [bas, haut] = nord ? [84.9, 86] : [-86, -84.9];
    for (let i = 0; i < SECTEURS; i += 1) {
      const ouest = -180 + i * pas;
      features.push({
        type: 'Feature',
        properties: { couleur: `rgb(${couleurCalotte(nord, ouest + pas / 2, soleil).join(', ')})` },
        geometry: { type: 'Polygon', coordinates: [[[ouest, bas], [ouest + pas, bas], [ouest + pas, haut], [ouest, haut], [ouest, bas]]] },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

const images = new Map(); // adresse → promesse des pixels RGBA

function pixelsDe(adresse) {
  if (images.has(adresse)) return images.get(adresse);
  const promesse = fetch(adresse)
    .then((reponse) => {
      if (!reponse.ok) throw new Error(`HTTP ${reponse.status}`);
      return reponse.blob();
    })
    .then((blob) => createImageBitmap(blob))
    .then((bitmap) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
      const contexte = canvas.getContext('2d', { willReadFrequently: true });
      contexte.drawImage(bitmap, 0, 0, 256, 256);
      bitmap.close?.();
      return contexte.getImageData(0, 0, 256, 256).data;
    });
  promesse.catch(() => images.delete(adresse)); // un échec sera retenté
  images.set(adresse, promesse);
  while (images.size > TUILES_GARDEES) images.delete(images.keys().next().value);
  return promesse;
}

const adresse = (modele, z, x, y) => modele.replace('{z}', z).replace('{x}', x).replace('{y}', y);
// Mode frise de Soleil et Lune (heure-espace.js) : au pas du curseur, pour que la Terre tourne sans à-coups
const PAS_FRISE = 5 * 60 * 1000;
// null en plein jour (jeux) : une seule série de tuiles, sans nuit
const instantArrondi = () => {
  if (pleinJour()) return null;
  const pas = enModeFrise() ? PAS_FRISE : PAS_HEURE;
  return Math.floor(instantEspace() / pas) * pas;
};

export function initGlobeNuit(map) {
  addProtocol(PROTOCOLE, async ({ url }) => {
    // « jour » au lieu de l'instant : plein jour
    const [, quand, ...coordonnees] = url.match(/^[\w-]+:\/\/(\d+|jour)\/(\d+)\/(\d+)\/(\d+)/);
    const [z, x, y] = coordonnees.map(Number);
    const [jour, nuit] = await Promise.all([pixelsDe(adresse(JOUR, z, x, y)), pixelsDe(adresse(NUIT, z, x, y))]);
    const soleil = quand === 'jour' ? null : pointSubsolaire(new Date(Number(quand)));
    const pixels = melangerTuile(jour, nuit, z, x, y, soleil);
    return { data: await createImageBitmap(new ImageData(pixels, 256, 256)) };
  });

  let instant = instantArrondi();
  const tuiles = () => [`${PROTOCOLE}://${instant ?? 'jour'}/{z}/{x}/{y}`];

  // Au-dessus de tous les fonds (ils se posent sous le repère), sous les pentes, ombres et calques
  function poser() {
    if (map.getSource(SOURCE)) return;
    map.addSource(SOURCE, {
      type: 'raster',
      tiles: tuiles(),
      tileSize: 256,
      maxzoom: 8,
      attribution: 'Globe : <a href="https://earthdata.nasa.gov/gibs" target="_blank" rel="noopener">NASA GIBS</a> · étoiles : <a href="https://github.com/ofrohn/d3-celestial" target="_blank" rel="noopener">d3-celestial</a> (Hipparcos) · planètes : <a href="https://www.solarsystemscope.com/textures/" target="_blank" rel="noopener">Solar System Scope</a> (CC BY 4.0)',
    });
    map.addLayer(
      {
        id: SOURCE,
        type: 'raster',
        source: SOURCE,
        maxzoom: ZOOM_FIN,
        paint: {
          'raster-opacity': ['interpolate', ['linear'], ['zoom'], ZOOM_PLEIN, 1, ZOOM_FIN, 0],
          'raster-fade-duration': 0,
        },
      },
      map.getLayer(REPERE_CALQUES) ? REPERE_CALQUES : 'montis-road-casing',
    );
    map.addSource(CALOTTES, { type: 'geojson', data: calottes(instant) });
    map.addLayer(
      {
        id: CALOTTES,
        type: 'fill',
        source: CALOTTES,
        maxzoom: ZOOM_FIN,
        paint: {
          'fill-color': ['get', 'couleur'],
          'fill-antialias': false, // sinon un filet entre deux tranches
          'fill-opacity': ['interpolate', ['linear'], ['zoom'], ZOOM_PLEIN, 1, ZOOM_FIN, 0],
        },
      },
      map.getLayer(REPERE_CALQUES) ? REPERE_CALQUES : 'montis-road-casing',
    );
  }
  poser();
  map.on('style.load', poser);

  // Le soleil avance : nouvelles tuiles toutes les dix minutes, seulement si le globe est visible
  setInterval(() => {
    const nouvel = instantArrondi();
    if (nouvel === instant || map.getZoom() >= ZOOM_FIN) return;
    instant = nouvel;
    map.getSource(SOURCE)?.setTiles(tuiles());
    map.getSource(CALOTTES)?.setData(calottes(instant));
  }, 60 * 1000);
  map.on('zoomend', () => {
    const nouvel = instantArrondi();
    if (nouvel !== instant && map.getZoom() < ZOOM_FIN) {
      instant = nouvel;
      map.getSource(SOURCE)?.setTiles(tuiles());
      map.getSource(CALOTTES)?.setData(calottes(instant));
    }
  });

  // Heure de la frise : pendant un glissement, au plus une nouvelle série de tuiles toutes les 120 ms (chacune
  // est remélangée sur l'appareil), la dernière toujours appliquée
  let attente = null;
  let dernier = 0;
  function suivreHeure() {
    clearTimeout(attente);
    const reste = 120 - (performance.now() - dernier);
    if (reste > 0) {
      attente = setTimeout(suivreHeure, reste);
      return;
    }
    dernier = performance.now();
    const nouvel = instantArrondi();
    if (nouvel === instant) return;
    instant = nouvel;
    map.getSource(SOURCE)?.setTiles(tuiles());
    map.getSource(CALOTTES)?.setData(calottes(instant));
  }
  window.addEventListener('montis:heure-espace', suivreHeure);
}
