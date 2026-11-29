// Planètes dessinées comme sur une photo (couleurs et motifs de leurs vraies images : bandes de Jupiter et sa Grande
// Tache rouge, anneaux de Saturne, calotte de Mars…), générées sur l'appareil : rien à télécharger, net à toute
// taille. Le ciel de l'espace (ciel.js) les pose à leur place ; la bulle d'une planète touchée en montre une plus
// grande (lune-bulle.js).

// Petit générateur pseudo-aléatoire : le même dessin à chaque fois
function hasard(graine) {
  let s = graine;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const MOTIFS = {
  mercure: { fond: ['#b5aea6', '#8f8880'], taches: { n: 26, couleur: 'rgba(70, 64, 60, 0.35)', taille: [0.05, 0.16] } },
  venus: { fond: ['#f4e7c4', '#d9c08a'], voiles: ['rgba(255, 250, 230, 0.35)', 'rgba(200, 170, 110, 0.25)'] },
  mars: { fond: ['#d9774a', '#a8482a'], taches: { n: 10, couleur: 'rgba(90, 40, 25, 0.45)', taille: [0.12, 0.3] }, calotte: true },
  jupiter: {
    bandes: [['#efe3cf', 0], ['#c9a27c', 0.18], ['#f2e8d8', 0.3], ['#b88458', 0.42], ['#eadbc4', 0.52], ['#c39268', 0.62], ['#f0e4d0', 0.74], ['#bf9672', 0.86], ['#e8dcc8', 1]],
    tache: true,
  },
  saturne: { bandes: [['#f3e2b8', 0], ['#dcc08a', 0.25], ['#f0dcae', 0.45], ['#d4b47e', 0.62], ['#ecd6a6', 0.8], ['#cfae78', 1]], anneaux: true },
  uranus: { fond: ['#c9eef0', '#8fcfd6'] },
  neptune: { fond: ['#5b7fe0', '#2c49a8'], voiles: ['rgba(170, 200, 255, 0.35)'], tacheSombre: true },
};

// Image carrée d'une planète, de `taille` px (les anneaux de Saturne débordent : le disque y fait 46 % de l'image)
const cache = new Map();
export function imagePlanete(id, taille) {
  const cle = `${id}/${taille}`;
  if (cache.has(cle)) return cache.get(cle);
  const echelle = Math.max(1, Math.round(window.devicePixelRatio || 1));
  const toile = document.createElement('canvas');
  toile.width = toile.height = taille * echelle;
  const g = toile.getContext('2d');
  g.scale(echelle, echelle);
  const m = MOTIFS[id];
  const c = taille / 2;
  const r = m.anneaux ? taille * 0.23 : taille / 2 - 0.5;
  const alea = hasard(id.length * 7919 + id.charCodeAt(0));

  const anneaux = (devant) => {
    // Anneaux inclinés : la moitié de devant passe sur le disque, celle de derrière dessous
    g.save();
    g.translate(c, c);
    g.rotate(-0.38);
    for (const [rayon, largeur, couleur] of [[2.05, 0.28, 'rgba(214, 190, 140, 0.85)'], [1.62, 0.32, 'rgba(236, 216, 170, 0.9)'], [1.32, 0.12, 'rgba(180, 160, 120, 0.5)']]) {
      g.strokeStyle = couleur;
      g.lineWidth = r * largeur;
      g.beginPath();
      g.ellipse(0, 0, r * rayon, r * rayon * 0.32, 0, devant ? 0 : Math.PI, devant ? Math.PI : Math.PI * 2);
      g.stroke();
    }
    g.restore();
  };
  if (m.anneaux) anneaux(false);

  g.save();
  g.beginPath();
  g.arc(c, c, r, 0, Math.PI * 2);
  g.clip();
  if (m.bandes) {
    const degrade = g.createLinearGradient(0, c - r, 0, c + r);
    m.bandes.forEach(([couleur, position]) => degrade.addColorStop(position, couleur));
    g.fillStyle = degrade;
    g.fillRect(c - r, c - r, 2 * r, 2 * r);
  } else {
    const degrade = g.createLinearGradient(c - r, c - r, c + r, c + r);
    degrade.addColorStop(0, m.fond[0]);
    degrade.addColorStop(1, m.fond[1]);
    g.fillStyle = degrade;
    g.fillRect(c - r, c - r, 2 * r, 2 * r);
  }
  if (m.taches) {
    g.fillStyle = m.taches.couleur;
    for (let i = 0; i < m.taches.n; i += 1) {
      const [min, max] = m.taches.taille;
      g.beginPath();
      g.ellipse(c + (alea() * 2 - 1) * r, c + (alea() * 2 - 1) * r, r * (min + alea() * (max - min)), r * (min + alea() * (max - min)) * 0.7, alea() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
  }
  for (const voile of m.voiles ?? []) {
    g.strokeStyle = voile;
    g.lineWidth = r * 0.22;
    for (let i = 0; i < 3; i += 1) {
      g.beginPath();
      const y = c + (alea() * 1.4 - 0.7) * r;
      g.moveTo(c - r, y);
      g.bezierCurveTo(c - r * 0.3, y - r * 0.4 * alea(), c + r * 0.3, y + r * 0.4 * alea(), c + r, y - r * 0.1);
      g.stroke();
    }
  }
  if (m.calotte) {
    g.fillStyle = 'rgba(250, 246, 240, 0.9)';
    g.beginPath();
    g.ellipse(c, c - r * 0.92, r * 0.42, r * 0.2, 0, 0, Math.PI * 2);
    g.fill();
  }
  if (m.tache) {
    g.fillStyle = 'rgba(196, 98, 62, 0.85)';
    g.beginPath();
    g.ellipse(c + r * 0.3, c + r * 0.32, r * 0.2, r * 0.11, 0, 0, Math.PI * 2);
    g.fill();
  }
  if (m.tacheSombre) {
    g.fillStyle = 'rgba(20, 30, 90, 0.6)';
    g.beginPath();
    g.ellipse(c - r * 0.25, c + r * 0.2, r * 0.18, r * 0.1, 0, 0, Math.PI * 2);
    g.fill();
  }
  // Volume : bord assombri, reflet doux en haut à gauche
  const ombre = g.createRadialGradient(c - r * 0.3, c - r * 0.3, r * 0.1, c, c, r);
  ombre.addColorStop(0, 'rgba(255, 255, 255, 0.18)');
  ombre.addColorStop(0.6, 'rgba(0, 0, 0, 0)');
  ombre.addColorStop(1, 'rgba(0, 0, 0, 0.45)');
  g.fillStyle = ombre;
  g.fillRect(c - r, c - r, 2 * r, 2 * r);
  g.restore();
  if (m.anneaux) anneaux(true);

  cache.set(cle, toile);
  return toile;
}

// Dessine une planète dans le ciel : centrée en (x, y), `taille` px, sa face sombre tournée à l'opposé du soleil
// (`versSoleil` : angle à l'écran, radians) selon sa part éclairée (Mercure et Vénus en croissant)
export function dessinerPlanete(contexte, id, x, y, taille, { versSoleil = null, eclairee = 1 } = {}) {
  const image = imagePlanete(id, taille);
  // Un léger halo pour la repérer sur le fond étoilé
  const r = id === 'saturne' ? taille * 0.23 : taille / 2;
  const halo = contexte.createRadialGradient(x, y, r * 0.9, x, y, r * 2.2);
  halo.addColorStop(0, 'rgba(230, 236, 255, 0.22)');
  halo.addColorStop(1, 'rgba(230, 236, 255, 0)');
  contexte.fillStyle = halo;
  contexte.beginPath();
  contexte.arc(x, y, r * 2.2, 0, Math.PI * 2);
  contexte.fill();
  contexte.drawImage(image, x - taille / 2, y - taille / 2, taille, taille);
  if (versSoleil === null || eclairee > 0.97) return;
  // Partie sombre : du bord opposé au soleil jusqu'au terminateur (ellipse de demi-largeur r·|2k − 1|)
  contexte.save();
  contexte.translate(x, y);
  contexte.rotate(versSoleil);
  contexte.fillStyle = 'rgba(6, 9, 20, 0.88)';
  contexte.beginPath();
  const pas = 24;
  for (let i = 0; i <= pas; i += 1) {
    const a = Math.PI / 2 + (i / pas) * Math.PI; // bord du côté opposé au soleil, de bas en haut
    contexte.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  for (let i = 0; i <= pas; i += 1) {
    const yy = -r + (2 * r * i) / pas;
    contexte.lineTo(-(2 * eclairee - 1) * Math.sqrt(Math.max(0, r * r - yy * yy)), yy);
  }
  contexte.closePath();
  contexte.fill();
  contexte.restore();
}
