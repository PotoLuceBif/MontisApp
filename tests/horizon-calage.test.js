import { describe, expect, it } from 'vitest';
import { calerHorizon, carteBords, crete, partieVisible } from '../src/horizon-calage.js';

// Générateur pseudo-aléatoire stable
function hasard(graine) {
  let s = graine;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

// Image de montagne : ciel clair bleuté au-dessus de la crête vue depuis `vraie`, sol sombre et texturé dessous,
// et un bâtiment sombre qui dépasse (piège : un bord net qui n'est pas la crête)
function paysage(profil, vraie, { batiment = true, ciel = [190, 205, 225] } = {}) {
  const { largeur, hauteur } = vraie;
  const pts = crete(profil, vraie, { pas: 1 });
  const ligne = new Float32Array(largeur).fill(hauteur / 2);
  for (const p of pts) {
    const x = Math.round(p.x);
    if (x >= 0 && x < largeur) ligne[x] = p.y;
  }
  const alea = hasard(7);
  const px = new Uint8ClampedArray(largeur * hauteur * 4);
  for (let y = 0; y < hauteur; y += 1) {
    for (let x = 0; x < largeur; x += 1) {
      const i = (y * largeur + x) * 4;
      const dansBatiment = batiment && x > largeur * 0.12 && x < largeur * 0.2 && y > ligne[x] - hauteur * 0.15;
      const bruit = (alea() - 0.5) * 24;
      if (y < ligne[x] && !dansBatiment) {
        px[i] = ciel[0] + bruit; px[i + 1] = ciel[1] + bruit; px[i + 2] = ciel[2] + bruit;
      } else {
        const t = dansBatiment ? 60 : 95 + Math.sin(x * 0.7) * 25 + (alea() - 0.5) * 60;
        px[i] = t; px[i + 1] = t * 1.02; px[i + 2] = t * 0.9;
      }
      px[i + 3] = 255;
    }
  }
  return px;
}

// Une chaîne de montagnes : quelques sommets à 1 à 4° au-dessus de l'horizon
const chaine = (cap) => 1.5 + 1.8 * Math.sin(cap * 0.21) + 1.1 * Math.sin(cap * 0.57 + 1) + 0.6 * Math.sin(cap * 1.3);
const VUE = { cap: 150, inclinaison: 2, champ: 50, largeur: 180, hauteur: 240 };

describe('Horizon : recalage sur l’image', () => {
  it('retrouve une erreur de boussole et d’inclinaison', () => {
    const image = paysage(chaine, VUE);
    const bords = carteBords(image, VUE.largeur, VUE.hauteur);
    // La boussole dit 4,5° de trop, l'inclinaison 2° de moins : il faut ajouter -4,5 et +2
    const r = calerHorizon(bords, VUE.largeur, VUE.hauteur, chaine, { ...VUE, cap: VUE.cap + 4.5, inclinaison: VUE.inclinaison - 2 });
    expect(r.fiable).toBe(true);
    expect(r.capFiable).toBe(true);
    expect(r.cap).toBeCloseTo(-4.5, 0);
    expect(Math.abs(r.cap + 4.5)).toBeLessThan(0.4);
    expect(Math.abs(r.inclinaison - 2)).toBeLessThan(0.4);
  });

  it('sous un ciel gris d’hiver aussi', () => {
    const image = paysage(chaine, VUE, { ciel: [200, 200, 202] });
    const bords = carteBords(image, VUE.largeur, VUE.hauteur);
    const r = calerHorizon(bords, VUE.largeur, VUE.hauteur, chaine, { ...VUE, cap: VUE.cap - 6, inclinaison: VUE.inclinaison + 1.5 });
    expect(r.capFiable).toBe(true);
    expect(Math.abs(r.cap - 6)).toBeLessThan(0.4);
    expect(Math.abs(r.inclinaison + 1.5)).toBeLessThan(0.4);
  });

  it('crête plate : l’inclinaison seule, le cap n’est pas touché', () => {
    const plate = () => 1;
    const image = paysage(plate, VUE, { batiment: false });
    const bords = carteBords(image, VUE.largeur, VUE.hauteur);
    const r = calerHorizon(bords, VUE.largeur, VUE.hauteur, plate, { ...VUE, cap: VUE.cap + 5, inclinaison: VUE.inclinaison - 1 });
    expect(r.fiable).toBe(true);
    expect(r.capFiable).toBe(false);
    expect(r.cap).toBe(0);
    expect(Math.abs(r.inclinaison - 1)).toBeLessThan(0.4);
  });

  it('cap douteux sur une crête qui penche : l’inclinaison est celle du cap de la boussole', () => {
    // Une pente régulière : décaler le cap revient à décaler l'inclinaison, le cap ne peut pas être sûr
    const pente = (cap) => 2 + 0.25 * ((((cap - 150 + 180) % 360) + 360) % 360 - 180);
    const image = paysage(pente, VUE, { batiment: false });
    const bords = carteBords(image, VUE.largeur, VUE.hauteur);
    const r = calerHorizon(bords, VUE.largeur, VUE.hauteur, pente, { ...VUE, inclinaison: VUE.inclinaison - 1.5 });
    expect(r.capFiable).toBe(false);
    expect(r.cap).toBe(0);
    expect(Math.abs(r.inclinaison - 1.5)).toBeLessThan(0.3);
  });

  it('une image sans ciel (un mur) ne recale rien', () => {
    const alea = hasard(3);
    const image = new Uint8ClampedArray(VUE.largeur * VUE.hauteur * 4).map((_, i) => (i % 4 === 3 ? 255 : 120 + alea() * 30));
    const bords = carteBords(image, VUE.largeur, VUE.hauteur);
    const r = calerHorizon(bords, VUE.largeur, VUE.hauteur, chaine, VUE);
    expect(r === null || r.fiable === false).toBe(true);
  });

  it('un ciel en dégradé sans montagne ne déplace pas la crête', () => {
    // Frontière floue et droite (brume, dégradé) : rien n'a la forme de la chaîne, on ne recale pas
    const { largeur, hauteur } = VUE;
    const image = new Uint8ClampedArray(largeur * hauteur * 4);
    for (let y = 0; y < hauteur; y += 1) {
      const t = Math.min(1, Math.max(0, (y - hauteur * 0.42) / (hauteur * 0.08)));
      for (let x = 0; x < largeur; x += 1) {
        const i = (y * largeur + x) * 4;
        image[i] = 200 - 120 * t; image[i + 1] = 210 - 120 * t; image[i + 2] = 225 - 140 * t; image[i + 3] = 255;
      }
    }
    const r = calerHorizon(carteBords(image, largeur, hauteur), largeur, hauteur, chaine, VUE);
    expect(r === null || r.fiable === false).toBe(true);
  });

  it('partie visible d’une vidéo en « cover »', () => {
    // Vidéo 1920 × 1080 sur un écran en portrait 390 × 844 : on n'en voit que le milieu
    const p = partieVisible(1920, 1080, 390, 844);
    expect(p.sh).toBeCloseTo(1080);
    expect(p.sl).toBeCloseTo(1080 * 390 / 844);
    expect(p.sx).toBeCloseTo((1920 - p.sl) / 2);
    expect(p.sy).toBeCloseTo(0);
  });
});
