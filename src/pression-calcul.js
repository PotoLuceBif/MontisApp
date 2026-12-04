// Carte de pression (lot 4.6) : pression au niveau de la mer de GFS (NOAA), servie par le relais
// /api/pression pour une heure, sur une grille régulière de 0,5°. Calculs purs communs au relais et à l'appli
// (testés) : codage sur un octet, pression en un point, couleurs, isobares et centres des dépressions et des
// anticyclones.
//
// Codage d'une maille : 0 sans donnée, puis 1 + (hPa − 925) × 2 (une demi-hectopascal, de 925 à 1 052 hPa).

const BASE = 925;
const PAS_CODE = 0.5;
export const PAS_ISOBARES = 4; // hPa, comme les cartes de Météo-France
export const NORMALE = 1013; // hPa : ni dépression ni anticyclone

export function encoderPressions(pascals) {
  const codes = new Uint8Array(pascals.length);
  for (let k = 0; k < pascals.length; k += 1) {
    const hpa = pascals[k] / 100;
    if (Number.isFinite(hpa)) codes[k] = 1 + Math.max(0, Math.min(254, Math.round((hpa - BASE) / PAS_CODE)));
  }
  return codes;
}
export const decoderPression = (code) => (code ? BASE + (code - 1) * PAS_CODE : null);

// Une maille sur `pas` dans chaque direction (0,25° → 0,5° avec pas 2) : la pression varie lentement, et la
// réponse pèse quatre fois moins
export function reduireGrille({ ni, nj, lat1, lon1, lat2, lon2 }, valeurs, pas = 2) {
  const ni2 = Math.floor((ni - 1) / pas) + 1;
  const nj2 = Math.floor((nj - 1) / pas) + 1;
  const sortie = new Float32Array(ni2 * nj2);
  for (let j = 0; j < nj2; j += 1) {
    for (let i = 0; i < ni2; i += 1) sortie[j * ni2 + i] = valeurs[j * pas * ni + i * pas];
  }
  const pasLat = (lat2 - lat1) / (nj - 1);
  const pasLng = (((lon2 - lon1 + 360) % 360) || 360) / (ni - 1);
  return {
    grille: { ni: ni2, nj: nj2, lat1, lon1, lat2: lat1 + pasLat * pas * (nj2 - 1), lon2: lon1 + pasLng * pas * (ni2 - 1) },
    valeurs: sortie,
  };
}

// Pas de la grille en degrés, et la grille fait-elle le tour de la Terre ?
function geometrie({ ni, nj, lat1, lon1, lat2, lon2 }) {
  const pasLat = (lat2 - lat1) / (nj - 1);
  const etendue = ((lon2 - lon1 + 360) % 360) || 360;
  const pasLng = etendue / (ni - 1);
  return { pasLat, pasLng, tour: etendue + pasLng >= 359.999 };
}

// Pression (hPa) en un point, lissée entre les quatre mailles qui l'entourent ; null hors de la grille
export function pressionAu(grille, codes, lng, lat) {
  const { ni, nj, lat1, lon1 } = grille;
  const { pasLat, pasLng, tour } = geometrie(grille);
  const fy = (lat - lat1) / pasLat;
  if (fy < 0 || fy > nj - 1) return null;
  const fx = ((((lng - lon1) % 360) + 360) % 360) / pasLng;
  if (!tour && fx > ni - 1) return null;
  const j0 = Math.min(nj - 2, Math.floor(fy));
  const i0 = Math.floor(fx);
  const dy = fy - j0;
  const dx = fx - i0;
  const colonne = (i) => (tour ? i % ni : Math.min(ni - 1, i));
  let somme = 0;
  let poids = 0;
  for (const [j, i, p] of [[j0, i0, (1 - dx) * (1 - dy)], [j0, i0 + 1, dx * (1 - dy)], [j0 + 1, i0, (1 - dx) * dy], [j0 + 1, i0 + 1, dx * dy]]) {
    const valeur = decoderPression(codes[j * ni + colonne(i)]);
    if (valeur === null || p === 0) continue;
    somme += valeur * p;
    poids += p;
  }
  return poids > 0 ? somme / poids : null;
}

// Échelle continue (demande du propriétaire du 10 novembre 2026, d'après Meteo-Parapente) : bleus pour les
// dépressions, blanc bleuté autour de la normale, rouges pour les anticyclones
export const ECHELLE_PRESSION = [
  [970, [40, 40, 140]],
  [985, [45, 90, 200]],
  [1000, [90, 160, 230]],
  [1008, [170, 210, 240]],
  [1013, [235, 240, 245]],
  [1018, [250, 210, 170]],
  [1025, [240, 140, 90]],
  [1033, [215, 60, 50]],
  [1045, [140, 20, 40]],
];
export const BORNES_LEGENDE = [980, 1000, 1013, 1025, 1040];

export function couleurPression(hpa) {
  if (!Number.isFinite(hpa)) return null;
  const e = ECHELLE_PRESSION;
  if (hpa <= e[0][0]) return e[0][1];
  for (let k = 1; k < e.length; k += 1) {
    if (hpa <= e[k][0]) {
      const t = (hpa - e[k - 1][0]) / (e[k][0] - e[k - 1][0]);
      return e[k][1].map((c, n) => Math.round(e[k - 1][1][n] + (c - e[k - 1][1][n]) * t));
    }
  }
  return e[e.length - 1][1];
}

// Pixels RGBA d'une tuile z/x/y de 256 px, la pression calculée tous les 8 px puis interpolée
export function pixelsPression(grille, codes, z, x, y, { opacite = 255 } = {}) {
  const pixels = new Uint8ClampedArray(256 * 256 * 4);
  const monde = 256 * 2 ** z;
  const PAS = 8;
  const cotes = 256 / PAS + 1;
  const valeurs = new Float32Array(cotes * cotes);
  for (let gy = 0; gy < cotes; gy += 1) {
    const yMonde = y * 256 + gy * PAS;
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * yMonde) / monde))) * 180) / Math.PI;
    for (let gx = 0; gx < cotes; gx += 1) {
      const lng = ((x * 256 + gx * PAS) / monde) * 360 - 180;
      valeurs[gy * cotes + gx] = pressionAu(grille, codes, lng, lat) ?? NaN;
    }
  }
  for (let py = 0; py < 256; py += 1) {
    const gy = Math.min(cotes - 2, Math.floor(py / PAS));
    const ty = (py - gy * PAS) / PAS;
    for (let px = 0; px < 256; px += 1) {
      const gx = Math.min(cotes - 2, Math.floor(px / PAS));
      const tx = (px - gx * PAS) / PAS;
      const a = valeurs[gy * cotes + gx];
      const b = valeurs[gy * cotes + gx + 1];
      const c = valeurs[(gy + 1) * cotes + gx];
      const d = valeurs[(gy + 1) * cotes + gx + 1];
      const couleur = couleurPression((a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty);
      if (!couleur) continue;
      const o = (py * 256 + px) * 4;
      pixels[o] = couleur[0];
      pixels[o + 1] = couleur[1];
      pixels[o + 2] = couleur[2];
      pixels[o + 3] = opacite;
    }
  }
  return pixels;
}

// Champ de pression lissé (hPa, NaN sans donnée) : au-dessus du relief, la pression réduite au niveau de la mer
// ondule de maille en maille ; deux passes de moyenne 3 × 3 gardent les grands systèmes et effacent ces vaguelettes
export function champLisse(grille, codes, passes = 2) {
  const { ni, nj } = grille;
  const { tour } = geometrie(grille);
  let champ = new Float32Array(ni * nj);
  for (let k = 0; k < champ.length; k += 1) champ[k] = decoderPression(codes[k]) ?? NaN;
  for (let p = 0; p < passes; p += 1) {
    const suivant = new Float32Array(champ.length);
    for (let j = 0; j < nj; j += 1) {
      for (let i = 0; i < ni; i += 1) {
        let somme = 0;
        let n = 0;
        for (let dj = -1; dj <= 1; dj += 1) {
          const jj = j + dj;
          if (jj < 0 || jj >= nj) continue;
          for (let di = -1; di <= 1; di += 1) {
            let ii = i + di;
            if (tour) ii = (ii + ni) % ni;
            else if (ii < 0 || ii >= ni) continue;
            const v = champ[jj * ni + ii];
            if (Number.isNaN(v)) continue;
            somme += v;
            n += 1;
          }
        }
        suivant[j * ni + i] = n ? somme / n : NaN;
      }
    }
    champ = suivant;
  }
  return champ;
}

// Isobares tous les `pas` hPa (carrés qui marchent sur la grille), en lignes : { hpa, coordonnees[] }. Chaque
// maille ne regarde que les niveaux compris entre ses coins. Les segments de chaque niveau sont raccordés bout à
// bout, pour que les étiquettes aient une ligne à suivre ; les bouts trop courts (moins de `pointsMin` points) sont
// laissés. Entre ±`latMax` seulement (au-delà, la projection étire tout).
export function isobares(grille, champ, { pas = PAS_ISOBARES, latMax = 80, pointsMin = 6 } = {}) {
  const { ni, nj, lat1, lon1 } = grille;
  const { pasLat, pasLng, tour } = geometrie(grille);
  const val = (i, j) => champ[j * ni + (tour ? i % ni : i)];
  const colonnes = tour ? ni : ni - 1;
  const parNiveau = new Map();
  for (let j = 0; j < nj - 1; j += 1) {
    const latHaut = lat1 + j * pasLat;
    if (Math.abs(latHaut) > latMax && Math.abs(latHaut + pasLat) > latMax) continue;
    for (let i = 0; i < colonnes; i += 1) {
      const a = val(i, j);
      const b = val(i + 1, j);
      const c = val(i + 1, j + 1);
      const d = val(i, j + 1);
      if (Number.isNaN(a + b + c + d)) continue;
      const bas = Math.min(a, b, c, d);
      const haut = Math.max(a, b, c, d);
      for (let niveau = Math.ceil(bas / pas) * pas; niveau <= haut; niveau += pas) {
        const cas = (a >= niveau ? 8 : 0) | (b >= niveau ? 4 : 0) | (c >= niveau ? 2 : 0) | (d >= niveau ? 1 : 0);
        if (cas === 0 || cas === 15) continue;
        // Points sur les quatre côtés, en coordonnées de grille (fi, fj)
        const pHaut = () => [i + (niveau - a) / (b - a), j];
        const pDroite = () => [i + 1, j + (niveau - b) / (c - b)];
        const pBas = () => [i + (niveau - d) / (c - d), j + 1];
        const pGauche = () => [i, j + (niveau - a) / (d - a)];
        const paires = {
          1: [[pGauche, pBas]], 2: [[pBas, pDroite]], 3: [[pGauche, pDroite]], 4: [[pHaut, pDroite]],
          5: [[pGauche, pHaut], [pBas, pDroite]], 6: [[pHaut, pBas]], 7: [[pGauche, pHaut]], 8: [[pGauche, pHaut]],
          9: [[pHaut, pBas]], 10: [[pGauche, pBas], [pHaut, pDroite]], 11: [[pHaut, pDroite]], 12: [[pGauche, pDroite]],
          13: [[pBas, pDroite]], 14: [[pGauche, pBas]],
        }[cas];
        if (!parNiveau.has(niveau)) parNiveau.set(niveau, []);
        for (const [p, q] of paires) parNiveau.get(niveau).push([p(), q()]);
      }
    }
  }
  const lngDe = (fi) => {
    const l = lon1 + fi * pasLng;
    return ((((l + 180) % 360) + 360) % 360) - 180;
  };
  const lignes = [];
  for (const [niveau, segments] of [...parNiveau].sort((x, y) => x[0] - y[0])) {
    for (const chaine of raccorder(segments)) {
      if (chaine.length < pointsMin) continue;
      // Une ligne qui traverse l'antiméridien est coupée en deux, sinon elle barrerait toute la carte
      let morceau = [];
      let precedent = null;
      for (const [fi, fj] of chaine) {
        const point = [lngDe(fi), lat1 + fj * pasLat];
        if (precedent && Math.abs(point[0] - precedent[0]) > 180) {
          if (morceau.length > 1) lignes.push({ hpa: niveau, coordonnees: morceau });
          morceau = [];
        }
        morceau.push([Math.round(point[0] * 1000) / 1000, Math.round(point[1] * 1000) / 1000]);
        precedent = point;
      }
      if (morceau.length > 1) lignes.push({ hpa: niveau, coordonnees: morceau });
    }
  }
  return lignes;
}

// Segments raccordés en chaînes par leurs extrémités communes
function raccorder(segments) {
  // Clé numérique d'un point (coordonnées de grille au dix-millième) : bien plus rapide qu'un texte
  const cle = ([x, y]) => Math.round(x * 1e4) * 1e8 + Math.round(y * 1e4);
  const parBout = new Map();
  segments.forEach((s, n) => {
    for (const bout of s) {
      const k = cle(bout);
      if (!parBout.has(k)) parBout.set(k, []);
      parBout.get(k).push(n);
    }
  });
  const pris = new Uint8Array(segments.length);
  const chaines = [];
  const prolonger = (chaine, versFin) => {
    for (;;) {
      const bout = versFin ? chaine[chaine.length - 1] : chaine[0];
      const suivant = parBout.get(cle(bout))?.find((n) => !pris[n]);
      if (suivant === undefined) return;
      pris[suivant] = 1;
      const [p, q] = segments[suivant];
      const autre = cle(p) === cle(bout) ? q : p;
      if (versFin) chaine.push(autre);
      else chaine.unshift(autre);
    }
  };
  segments.forEach((s, n) => {
    if (pris[n]) return;
    pris[n] = 1;
    const chaine = [s[0], s[1]];
    prolonger(chaine, true);
    prolonger(chaine, false);
    chaines.push(chaine);
  });
  return chaines;
}

// Centres des dépressions (D) et des anticyclones (A) : le point le plus bas (ou haut) à `rayon` degrés à la
// ronde, et nettement creusé (ou bombé) par rapport au cercle qui l'entoure (`ecart` hPa), pour ne pas marquer
// chaque petite ondulation d'un marais barométrique. Entre ±`latMax`.
export function centresPression(grille, champ, { rayon = 12, ecart = 4, latMax = 75 } = {}) {
  const { ni, nj, lat1, lon1 } = grille;
  const { pasLat, pasLng, tour } = geometrie(grille);
  const val = (i, j) => {
    if (j < 0 || j >= nj) return null;
    const v = champ[j * ni + (tour ? ((i % ni) + ni) % ni : Math.max(0, Math.min(ni - 1, i)))];
    return Number.isNaN(v) ? null : v;
  };
  const ri = Math.round(rayon / pasLng);
  const rj = Math.round(rayon / Math.abs(pasLat));
  const centres = [];
  const pasRecherche = Math.max(1, Math.round(1 / pasLng)); // un candidat par degré
  for (let j = 0; j < nj; j += pasRecherche) {
    const lat = lat1 + j * pasLat;
    if (Math.abs(lat) > latMax) continue;
    for (let i = 0; i < (tour ? ni : ni); i += pasRecherche) {
      const v = val(i, j);
      if (v === null) continue;
      let plusBas = true;
      let plusHaut = true;
      for (let dj = -rj; dj <= rj && (plusBas || plusHaut); dj += pasRecherche) {
        for (let di = -ri; di <= ri; di += pasRecherche) {
          if (!di && !dj) continue;
          const w = val(i + di, j + dj);
          if (w === null) continue;
          if (w < v) plusBas = false;
          if (w > v) plusHaut = false;
        }
      }
      if (!plusBas && !plusHaut) continue;
      // Moyenne sur le cercle de rayon `rayon`
      let somme = 0;
      let n = 0;
      for (let a = 0; a < 16; a += 1) {
        const w = val(i + Math.round(Math.cos((a * Math.PI) / 8) * ri), j + Math.round(Math.sin((a * Math.PI) / 8) * rj));
        if (w === null) continue;
        somme += w;
        n += 1;
      }
      if (!n) continue;
      const moyenne = somme / n;
      const type = plusBas && moyenne - v >= ecart ? 'D' : plusHaut && v - moyenne >= ecart ? 'A' : null;
      if (!type) continue;
      const lng = ((((lon1 + i * pasLng + 180) % 360) + 360) % 360) - 180;
      // Un plateau donne plusieurs points égaux : on garde le premier
      if (centres.some((c) => c.type === type && Math.abs(c.lat - lat) <= rayon && Math.abs(((c.lng - lng + 540) % 360) - 180) <= rayon)) continue;
      centres.push({ type, lng, lat, hpa: Math.round(v) });
    }
  }
  return centres;
}
