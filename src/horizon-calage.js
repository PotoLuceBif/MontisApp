// Recalage automatique d'Horizon (H.1, demande du propriétaire du 3 décembre 2026, sur le modèle de PeakVisor) :
// la ligne de crête calculée est calée sur celle de l'image de la caméra. La boussole d'un téléphone se trompe de
// quelques degrés (aimants, métal, froid), l'inclinaison d'un ou deux : on cherche le petit décalage de cap et
// d'inclinaison qui pose la crête calculée sur les bords les plus nets de l'image, là où le ciel, plus clair, laisse
// place à la montagne. Calculs purs (testés) ; `panorama.js` fournit l'image réduite et la crête.
import { projeter } from './panorama-calcul.js';

const RAD = Math.PI / 180;

// Bords « ciel au-dessus, relief dessous » d'une image RGBA (largeur × hauteur) : pour chaque pixel, de combien le
// dessus est plus clair (et plus bleu) que le dessous, sur deux pixels de part et d'autre. Rien en dessous de zéro :
// un bord sombre au-dessus d'un clair (une maison sur un pré) n'est pas une crête. Normalisé sur le 98e centile,
// pour qu'un ciel gris d'hiver compte autant qu'un ciel bleu.
export function carteBords(pixels, largeur, hauteur) {
  const lum = new Float32Array(largeur * hauteur);
  const bleu = new Float32Array(largeur * hauteur);
  for (let i = 0, j = 0; i < lum.length; i += 1, j += 4) {
    const r = pixels[j];
    const g = pixels[j + 1];
    const b = pixels[j + 2];
    lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    bleu[i] = b - r;
  }
  const bords = new Float32Array(largeur * hauteur);
  for (let y = 2; y < hauteur - 2; y += 1) {
    for (let x = 0; x < largeur; x += 1) {
      const i = y * largeur + x;
      const dessus = (lum[i - largeur] + lum[i - 2 * largeur]) / 2;
      const dessous = (lum[i + largeur] + lum[i + 2 * largeur]) / 2;
      const bleuDessus = (bleu[i - largeur] + bleu[i - 2 * largeur]) / 2;
      const bleuDessous = (bleu[i + largeur] + bleu[i + 2 * largeur]) / 2;
      bords[i] = Math.max(0, dessus - dessous) + 0.5 * Math.max(0, bleuDessus - bleuDessous);
    }
  }
  // 98e centile, sur un échantillon
  const echantillon = [];
  for (let i = 0; i < bords.length; i += 7) if (bords[i] > 0) echantillon.push(bords[i]);
  echantillon.sort((a, b) => a - b);
  const haut = echantillon.length ? echantillon[Math.floor(echantillon.length * 0.98)] : 0;
  if (haut > 0) for (let i = 0; i < bords.length; i += 1) bords[i] = Math.min(1, bords[i] / haut);
  return bords;
}

// Points de la crête à l'écran pour une vue : `profil` donne l'angle de la crête (degrés au-dessus de l'horizontale)
// selon le cap ; un point tous les `pas` px, tournés du roulis autour du centre (comme les traits dessinés)
export function crete(profil, vue, { pas = 2, roulis = 0 } = {}) {
  const champH = (2 * Math.atan(Math.tan((vue.champ / 2) * RAD) * (vue.largeur / vue.hauteur))) / RAD;
  const n = Math.max(8, Math.round(vue.largeur / pas));
  const [cx, cy] = [vue.largeur / 2, vue.centreY ?? vue.hauteur / 2];
  const [cr, sr] = [Math.cos(roulis * RAD), Math.sin(roulis * RAD)];
  const points = [];
  for (let k = 0; k <= n; k += 1) {
    const cap = vue.cap + champH * 0.6 * (k / n - 0.5) * 2;
    const angle = profil(cap);
    if (!Number.isFinite(angle)) continue;
    const p = projeter(cap, angle, vue);
    if (!p) continue;
    const [dx, dy] = [p.x - cx, p.y - cy];
    points.push({ x: cx + dx * cr - dy * sr, y: cy + dx * sr + dy * cr, angle });
  }
  return points;
}

// Note d'une crête posée sur la carte des bords : moyenne du meilleur bord à ±`rayon` px de chaque point dans
// l'image ; null si trop peu de points tombent dans l'image
function noter(points, bords, largeur, hauteur, rayon = 1) {
  let total = 0;
  let dedans = 0;
  for (const { x, y } of points) {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 0 || xi >= largeur || yi < rayon + 2 || yi >= hauteur - rayon - 2) continue;
    let m = 0;
    for (let d = -rayon; d <= rayon; d += 1) m = Math.max(m, bords[(yi + d) * largeur + xi]);
    total += m;
    dedans += 1;
  }
  return dedans >= points.length * 0.4 && dedans >= 12 ? total / dedans : null;
}

// Le décalage { cap, inclinaison } (degrés, à ajouter au regard) qui pose le mieux la crête sur l'image, et sa
// fiabilité. `vue` : regard actuel, à l'échelle de l'image analysée. Recherche large (±plageCap, ±plageIncl), puis
// fine autour du meilleur. Fiable si la crête se détache nettement de la moyenne ; cap fiable seulement si la
// crête a du relief (une crête plate glisse de côté sans que la note change : seule l'inclinaison est corrigée).
export function calerHorizon(bords, largeur, hauteur, profilBrut, vue, { roulis = 0, plageCap = 15, plageIncl = 8 } = {}) {
  // La crête lue une fois, tous les 0,05°, sur tout ce que la recherche peut viser : la lire à chaque essai coûtait
  // l'essentiel du calcul
  const champH = (2 * Math.atan(Math.tan((vue.champ / 2) * RAD) * (vue.largeur / vue.hauteur))) / RAD;
  const debut = vue.cap - champH * 0.6 - plageCap - 1;
  const n = Math.ceil((champH * 1.2 + 2 * plageCap + 2) / 0.05);
  const table = new Float32Array(n + 1);
  for (let k = 0; k <= n; k += 1) table[k] = profilBrut(debut + k * 0.05);
  const profil = (cap) => {
    const f = (cap - debut) / 0.05;
    const k = Math.max(0, Math.min(n - 1, Math.floor(f)));
    const t = Math.max(0, Math.min(1, f - k));
    return table[k] * (1 - t) + table[k + 1] * t;
  };
  // Un degré vaut `pxDegre` px dans l'image : la recherche grossière (pas de 1°) regarde à ±½° autour de chaque point
  const pxDegre = vue.hauteur / vue.champ;
  const rayonLarge = Math.max(1, Math.ceil(pxDegre * 0.55));
  const essai = (dCap, dIncl, rayon = 1, pas = 2) => noter(
    crete(profil, { ...vue, cap: vue.cap + dCap, inclinaison: (vue.inclinaison || 0) + dIncl }, { roulis, pas }),
    bords, largeur, hauteur, rayon,
  );
  const notes = [];
  let meilleur = null;
  for (let dCap = -plageCap; dCap <= plageCap + 1e-9; dCap += 1) {
    for (let dIncl = -plageIncl; dIncl <= plageIncl + 1e-9; dIncl += 1) {
      const n = essai(dCap, dIncl, rayonLarge, 3);
      if (n === null) continue;
      notes.push({ dCap, dIncl, n });
      if (!meilleur || n > meilleur.n) meilleur = { dCap, dIncl, n };
    }
  }
  if (!meilleur || notes.length < 20) return null;
  const grossier = meilleur;
  // Affinage : au quart de degré sur ±1°, puis au dixième sur ±0,25°
  for (const [etendue, pasFin] of [[1, 0.25], [0.25, 0.05]]) {
    const centre = { ...meilleur };
    let fin = null;
    for (let dCap = centre.dCap - etendue; dCap <= centre.dCap + etendue + 1e-9; dCap += pasFin) {
      for (let dIncl = centre.dIncl - etendue; dIncl <= centre.dIncl + etendue + 1e-9; dIncl += pasFin) {
        const n = essai(dCap, dIncl);
        if (n !== null && (!fin || n > fin.n)) fin = { dCap, dIncl, n };
      }
    }
    if (fin) meilleur = fin;
  }
  const tri = notes.map((x) => x.n).sort((a, b) => a - b);
  const mediane = tri[Math.floor(tri.length / 2)];
  // Le meilleur ailleurs en cap (à plus de 2,5°), à la même inclinaison ou presque : s'il vaut presque autant, le cap
  // est ambigu (crête plate, ou motif qui se répète)
  // Notés finement (±1 px) comme le meilleur : avec la tolérance large, une crête décalée de 3° gardait presque sa
  // note, et le cap passait pour ambigu
  let rival = 0;
  for (let d = 2.5; d <= plageCap; d += 0.5) {
    for (const signe of [-1, 1]) {
      for (const dIncl of [-0.5, 0, 0.5]) {
        const n = essai(meilleur.dCap + signe * d, meilleur.dIncl + dIncl);
        if (n !== null && n > rival) rival = n;
      }
    }
  }
  const angles = crete(profil, vue, { roulis }).map((p) => p.angle);
  const relief = angles.length ? Math.max(...angles) - Math.min(...angles) : 0;
  // La médiane vient de la recherche grossière : comparée à la meilleure note grossière ; les rivaux, au meilleur
  // La forme doit compter : une ligne droite (crête aplatie à son angle moyen) ne doit pas coller aussi bien. Sinon
  // le bord trouvé n'a pas la forme de nos montagnes (brume, toit, ciel en dégradé) : sur un simple dégradé, sans
  // montagne, l'inclinaison partait de 4° vers la frontière floue en se disant sûre
  let plat = 0;
  if (relief >= 0.4) {
    const moyenne = angles.reduce((a, b) => a + b, 0) / angles.length;
    for (let dIncl = -plageIncl - 3; dIncl <= plageIncl + 3 + 1e-9; dIncl += 0.25) {
      const n = noter(crete(() => moyenne, { ...vue, inclinaison: (vue.inclinaison || 0) + dIncl }, { roulis, pas: 2 }), bords, largeur, hauteur);
      if (n !== null && n > plat) plat = n;
    }
  }
  const forme = relief < 0.4 || meilleur.n >= Math.max(plat * 1.15, plat + 0.08);
  const net = forme && meilleur.n >= 0.3 && grossier.n >= mediane * 1.6;
  const capSur = net && relief >= 0.4 && rival < meilleur.n * 0.8;
  // Cap douteux : on garde celui de la boussole, et l'inclinaison doit être la meilleure à ce cap-là. Celle trouvée
  // avec un autre cap n'y vaut rien dès que la crête penche (essai sur le terrain du 9 décembre 2026 : 3° d'écart)
  let inclinaison = meilleur.dIncl;
  if (!capSur) {
    let auCap = null;
    for (let dIncl = -plageIncl; dIncl <= plageIncl + 1e-9; dIncl += 0.25) {
      const n = essai(0, dIncl);
      if (n !== null && (!auCap || n > auCap.n)) auCap = { dIncl, n };
    }
    if (auCap) {
      for (let dIncl = auCap.dIncl - 0.25; dIncl <= auCap.dIncl + 0.25 + 1e-9; dIncl += 0.05) {
        const n = essai(0, dIncl);
        if (n !== null && n > auCap.n) auCap = { dIncl, n };
      }
      inclinaison = auCap.dIncl;
    }
  }
  return {
    cap: capSur ? Math.round(meilleur.dCap * 10) / 10 : 0,
    inclinaison: Math.round(inclinaison * 10) / 10,
    fiable: net,
    capFiable: capSur,
    note: Math.round(meilleur.n * 100) / 100,
    // Pour comprendre un refus : relief de la crête vue (°), meilleure note grossière, médiane, meilleur rival en cap
    detail: { relief: Math.round(relief * 10) / 10, plat: Math.round(plat * 100) / 100, grossier: Math.round(grossier.n * 100) / 100, mediane: Math.round(mediane * 100) / 100, rival: Math.round(rival * 100) / 100 },
  };
}

// Cadrage de l'image de la caméra affichée en « cover » sur un écran largeur × hauteur : la partie de la vidéo
// (sx, sy, sl, sh, en px de la vidéo) qui est à l'écran, pour l'analyser telle qu'on la voit
export function partieVisible(videoL, videoH, ecranL, ecranH) {
  const echelle = Math.max(ecranL / videoL, ecranH / videoH);
  const sl = ecranL / echelle;
  const sh = ecranH / echelle;
  return { sx: (videoL - sl) / 2, sy: (videoH - sh) / 2, sl, sh };
}
