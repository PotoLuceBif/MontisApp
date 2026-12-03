// Planètes du ciel de l'espace, rendues comme des photos (demande du propriétaire du 1er décembre 2026 : « un rendu
// bien plus professionnel ») : la carte de surface de chaque planète (textures de Solar System Scope, tirées des
// images de la NASA, CC BY 4.0, réduites à 512 × 256 dans public/data/ciel/planetes/) plaquée sur une sphère, qui
// tourne à sa vraie vitesse, éclairée par le vrai soleil (phase, terminateur doux, bord assombri), et Saturne avec
// ses anneaux inclinés comme on les voit d'ici. Calculé pixel par pixel, gardé en cache tant que rien ne bouge assez
// pour se voir. Le ciel (ciel.js) les pose à leur place ; la bulle d'une planète touchée en montre une plus grande.
import { ouvertureAnneaux } from './planetes-calcul.js';

const DOSSIER = '/data/ciel/planetes';
const IDS = ['mercure', 'venus', 'mars', 'jupiter', 'saturne', 'uranus', 'neptune'];
// Période de rotation (heures ; négative : rétrograde)
const ROTATION = { mercure: 1407.6, venus: -5832.5, mars: 24.62, jupiter: 9.93, saturne: 10.66, uranus: -17.24, neptune: 16.11 };
// Planètes gazeuses : bord bien plus sombre que le centre
const GAZEUSES = new Set(['jupiter', 'saturne', 'uranus', 'neptune']);
// Couleur moyenne, le temps que les textures arrivent
const MOYENNE = { mercure: '#9c958d', venus: '#e6d3a3', mars: '#c1643c', jupiter: '#d8c0a0', saturne: '#e0c992', uranus: '#b3e2e8', neptune: '#4c6fd0' };
// Anneaux de Saturne : du bord intérieur de l'anneau C au bord extérieur de l'anneau A, en rayons de Saturne
const ANNEAU_DEDANS = 1.11;
const ANNEAU_DEHORS = 2.33;
// Part de l'image occupée par le disque de Saturne (les anneaux débordent jusqu'au bord)
const DISQUE_SATURNE = 0.42;

let textures = null; // id → { data, l, h }
let chargement = null;
function lireImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const toile = document.createElement('canvas');
      toile.width = image.naturalWidth;
      toile.height = image.naturalHeight;
      const g = toile.getContext('2d', { willReadFrequently: true });
      g.drawImage(image, 0, 0);
      resolve({ data: g.getImageData(0, 0, toile.width, toile.height).data, l: toile.width, h: toile.height });
    };
    image.onerror = () => reject(new Error(`Texture introuvable : ${url}`));
    image.src = url;
  });
}
// Les huit images (~110 Ko en tout), une seule fois ; gardées par le service worker comme tout public/
export function chargerTextures() {
  chargement ??= Promise.all([...IDS.map((id) => lireImage(`${DOSSIER}/${id}.jpg`)), lireImage(`${DOSSIER}/saturne-anneaux.png`)])
    .then((images) => {
      textures = Object.fromEntries(IDS.map((id, i) => [id, images[i]]));
      textures.anneaux = images[IDS.length];
    })
    .catch((erreur) => {
      chargement = null;
      throw erreur;
    });
  return chargement;
}
export const texturesPretes = () => textures !== null;

// Couleur d'une texture en (u, v) ∈ [0, 1[, interpolée entre ses quatre pixels voisins ; u fait le tour
function echantillon(t, u, v, sortie) {
  const x = (((u % 1) + 1) % 1) * t.l - 0.5;
  const y = Math.min(t.h - 1, Math.max(0, v * t.h - 0.5));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const xa = ((x0 % t.l) + t.l) % t.l;
  const xb = (xa + 1) % t.l;
  const yb = Math.min(t.h - 1, y0 + 1);
  for (let c = 0; c < 4; c += 1) {
    const a = t.data[(y0 * t.l + xa) * 4 + c] * (1 - fx) + t.data[(y0 * t.l + xb) * 4 + c] * fx;
    const b = t.data[(yb * t.l + xa) * 4 + c] * (1 - fx) + t.data[(yb * t.l + xb) * 4 + c] * fx;
    sortie[c] = a * (1 - fy) + b * fy;
  }
  return sortie;
}

const lisse = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const cache = new Map();
// Image carrée d'une planète de `taille` px (×densité de l'écran). `versSoleil` : direction du soleil à l'écran
// (radians), `eclairee` : part éclairée vue d'ici (0 à 1) ; sans soleil, pleine face. Rend null tant que les
// textures ne sont pas là (et lance leur chargement).
export function imagePlanete(id, taille, { versSoleil = null, eclairee = 1, instant = Date.now() } = {}) {
  if (!textures) {
    chargerTextures().catch(() => {});
    return null;
  }
  const echelle = Math.max(1, Math.round(window.devicePixelRatio || 1));
  const S = Math.max(4, Math.round(taille * echelle));
  // Rotation et lumière arrondies : on ne recalcule que ce qui se verrait
  const rotation = ((instant / 3600000 / ROTATION[id]) % 1) * Math.PI * 2;
  const angle = versSoleil === null ? null : Math.round(versSoleil / 0.08) * 0.08;
  const phase = Math.round(eclairee * 40) / 40;
  const tour = Math.round(rotation / 0.05) * 0.05;
  const ouverture = id === 'saturne' ? Math.round(ouvertureAnneaux(new Date(instant)) / 0.01) * 0.01 : 0;
  const cle = `${id}/${S}/${angle}/${phase}/${tour}/${ouverture}`;
  if (cache.has(cle)) return cache.get(cle);
  if (cache.size > 160) cache.clear();

  // Soleil : dans le plan de l'écran vers `angle`, tourné vers nous selon la phase (cos α = 2k − 1)
  const cosA = versSoleil === null ? 1 : Math.max(-1, Math.min(1, 2 * phase - 1));
  const sinA = Math.sqrt(1 - cosA * cosA);
  const soleil = [sinA * Math.cos(angle ?? 0), sinA * Math.sin(angle ?? 0), cosA];

  const toile = document.createElement('canvas');
  toile.width = toile.height = S;
  const g = toile.getContext('2d');
  const image = g.createImageData(S, S);
  const px = image.data;
  const c = S / 2;
  const saturne = id === 'saturne';
  const r = saturne ? S * DISQUE_SATURNE / 2 : S / 2 - 0.5;
  const t = textures[id];
  const gaz = GAZEUSES.has(id);
  const couleur = [0, 0, 0, 0];
  const couleurAnneau = [0, 0, 0, 0];
  // Anneaux : plan incliné de `ouverture` vers nous, pôle nord en haut
  const sinB = Math.sin(ouverture) || 1e-3;
  const cosB = Math.cos(ouverture);

  for (let j = 0; j < S; j += 1) {
    for (let i = 0; i < S; i += 1) {
      const nx = (i + 0.5 - c) / r;
      const ny = (j + 0.5 - c) / r;
      const d2 = nx * nx + ny * ny;
      let rouge = 0;
      let vert = 0;
      let bleu = 0;
      let alpha = 0;
      let zPlanete = -Infinity;
      if (d2 < 1.04) {
        const d = Math.sqrt(d2);
        // Bord adouci sur un pixel
        const bord = Math.min(1, Math.max(0, (1 - d) * r + 0.5));
        if (bord > 0) {
          const nz = Math.sqrt(Math.max(0, 1 - d2));
          zPlanete = nz;
          const lat = Math.asin(Math.max(-1, Math.min(1, -ny)));
          const lon = Math.atan2(nx, nz) + rotation;
          echantillon(t, lon / (Math.PI * 2) + 0.5, 0.5 - lat / Math.PI, couleur);
          // Lumière de Lommel-Seeliger (celle de la Lune et des planètes : 2 μ0 / (μ0 + μ)) : pleine face, le disque
          // reste lumineux jusqu'au bord ; avant, une loi de Lambert assombrissait tout le tour et faisait croire à
          // une ombre (Neptune, retour du propriétaire du 2 décembre 2026). Terminateur net mais adouci, léger
          // assombrissement du bord des seules géantes gazeuses, un rien de lumière cendrée côté nuit.
          const mu0 = nx * soleil[0] + ny * soleil[1] + nz * soleil[2];
          const jour = lisse(-0.03, 0.05, mu0) * Math.min(1.15, (2 * Math.max(0, mu0)) / (Math.max(0, mu0) + nz + 1e-3));
          const limbe = gaz ? 0.62 + 0.38 * nz ** 0.5 : 1;
          const lumiere = 0.02 + jour * limbe;
          // Couleurs prémultipliées par l'opacité (bord adouci), jusqu'à l'écriture
          rouge = couleur[0] * lumiere * bord;
          vert = couleur[1] * lumiere * bord;
          bleu = couleur[2] * lumiere * bord;
          alpha = bord;
        }
      }
      if (saturne) {
        // Point des anneaux sur ce pixel : z = y·cos B / sin B dans le plan incliné, rayon en rayons de Saturne
        const z = (ny * cosB) / sinB;
        const rho = Math.sqrt(nx * nx + ny * ny + z * z);
        if (rho >= ANNEAU_DEDANS && rho <= ANNEAU_DEHORS && z > zPlanete - 0.001) {
          echantillon(textures.anneaux, (rho - ANNEAU_DEDANS) / (ANNEAU_DEHORS - ANNEAU_DEDANS), 0.5, couleurAnneau);
          // Ombre de Saturne sur les anneaux, côté opposé au soleil
          const derriere = z < 0 && Math.hypot(nx - soleil[0] * z, ny - soleil[1] * z) < 1 && soleil[2] > 0.2 ? 0.25 : 1;
          const a = (couleurAnneau[3] / 255) * 0.95;
          const lum = 0.95 * derriere;
          rouge = rouge * (1 - a) + couleurAnneau[0] * lum * a;
          vert = vert * (1 - a) + couleurAnneau[1] * lum * a;
          bleu = bleu * (1 - a) + couleurAnneau[2] * lum * a;
          alpha = a + alpha * (1 - a);
        }
      }
      if (alpha <= 0) continue;
      const k = (j * S + i) * 4;
      px[k] = Math.min(255, rouge / alpha);
      px[k + 1] = Math.min(255, vert / alpha);
      px[k + 2] = Math.min(255, bleu / alpha);
      px[k + 3] = Math.round(alpha * 255);
    }
  }
  g.putImageData(image, 0, 0);
  cache.set(cle, toile);
  return toile;
}

// Dessine une planète dans le ciel : centrée en (x, y), `taille` px, éclairée du côté du soleil
export function dessinerPlanete(contexte, id, x, y, taille, { versSoleil = null, eclairee = 1 } = {}) {
  const r = id === 'saturne' ? (taille * DISQUE_SATURNE) / 2 : taille / 2;
  // Un halo à peine visible pour la repérer sur le fond étoilé, sans effet de néon
  const halo = contexte.createRadialGradient(x, y, r, x, y, r * 2.4);
  halo.addColorStop(0, 'rgba(220, 228, 255, 0.14)');
  halo.addColorStop(1, 'rgba(220, 228, 255, 0)');
  contexte.fillStyle = halo;
  contexte.beginPath();
  contexte.arc(x, y, r * 2.4, 0, Math.PI * 2);
  contexte.fill();
  const image = imagePlanete(id, taille, { versSoleil, eclairee });
  if (image) {
    contexte.drawImage(image, x - taille / 2, y - taille / 2, taille, taille);
    return;
  }
  // Textures pas encore là : un disque de sa couleur
  contexte.fillStyle = MOYENNE[id];
  contexte.beginPath();
  contexte.arc(x, y, r, 0, Math.PI * 2);
  contexte.fill();
}

// Soleil de `taille` px (×densité de l'écran), comme une photo prise au filtre (demande du propriétaire du 3 décembre
// 2026 : le rond dégradé faisait pâle figure à côté des planètes) : bord assombri et rougi (assombrissement centre-bord),
// granulation fine, deux petites taches. Calculé une fois par taille.
const cacheSoleil = new Map();
const bruit = (x, y) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
function bruitLisse(x, y) {
  const [x0, y0] = [Math.floor(x), Math.floor(y)];
  const [fx, fy] = [x - x0, y - y0];
  const [sx, sy] = [fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)];
  const haut = bruit(x0, y0) + (bruit(x0 + 1, y0) - bruit(x0, y0)) * sx;
  const bas = bruit(x0, y0 + 1) + (bruit(x0 + 1, y0 + 1) - bruit(x0, y0 + 1)) * sx;
  return haut + (bas - haut) * sy;
}
const TACHES = [{ x: -0.32, y: 0.18, r: 0.07 }, { x: 0.28, y: -0.26, r: 0.05 }];
export function imageSoleil(taille) {
  const echelle = Math.max(1, Math.round(window.devicePixelRatio || 1));
  const S = Math.max(4, Math.round(taille * echelle));
  if (cacheSoleil.has(S)) return cacheSoleil.get(S);
  const toile = document.createElement('canvas');
  toile.width = toile.height = S;
  const g = toile.getContext('2d');
  const image = g.createImageData(S, S);
  const px = image.data;
  const c = S / 2;
  const r = S / 2 - 0.5;
  for (let j = 0; j < S; j += 1) {
    for (let i = 0; i < S; i += 1) {
      const nx = (i + 0.5 - c) / r;
      const ny = (j + 0.5 - c) / r;
      const d = Math.hypot(nx, ny);
      if (d > 1 + 1 / r) continue;
      const mu = Math.sqrt(Math.max(0, 1 - d * d));
      // Bord plus sombre et plus rouge : la lumière y vient de couches plus froides
      const lumiere = 0.38 + 0.62 * Math.pow(mu, 0.55);
      const chaud = Math.pow(1 - mu, 1.4);
      const grain = 0.93 + 0.07 * (bruitLisse(nx * 22 + 9, ny * 22 + 3) * 0.65 + bruitLisse(nx * 47, ny * 47) * 0.35);
      let tache = 1;
      for (const t of TACHES) {
        const e = Math.hypot(nx - t.x, ny - t.y) / t.r;
        if (e < 1.6) tache = Math.min(tache, e < 0.55 ? 0.35 : e < 1 ? 0.35 + 0.5 * ((e - 0.55) / 0.45) : 0.85 + 0.15 * ((e - 1) / 0.6));
      }
      const k = lumiere * grain * tache;
      const n = (j * S + i) * 4;
      px[n] = Math.min(255, (255 - 18 * chaud) * k * 1.04);
      px[n + 1] = Math.min(255, (226 - 120 * chaud) * k);
      px[n + 2] = Math.min(255, (150 - 125 * chaud) * k);
      px[n + 3] = Math.round(255 * Math.max(0, Math.min(1, (1 - d) * r + 0.5)));
    }
  }
  g.putImageData(image, 0, 0);
  cacheSoleil.set(S, toile);
  return toile;
}
