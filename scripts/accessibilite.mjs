// Passe accessibilité (lot B.4) : sur les écrans principaux, en thèmes Montis, clair et sombre,
// relève les commandes sans nom pour un lecteur d'écran, les zones de toucher trop petites (téléphone)
// et les textes trop peu contrastés.
//
//   node scripts/accessibilite.mjs             écrans par défaut
//   node scripts/accessibilite.mjs meteo jeux  écrans dont le nom contient ces mots
//
// Résultat dans accessibilite/rapport.txt (une ligne par problème, regroupés par écran).
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import { ECRANS, FORMATS } from './captures.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const PAR_DEFAUT = ['accueil', 'menu', 'onglet-traces', 'onglet-explorer', 'parametres', 'bienvenue', 'meteo', 'meteo-vent', 'carte-fond', 'carte-relief', 'randonnee', 'parapente', 'ski-rando', 'traces-sortie', 'jeux', 'jeux-drapeaux', 'ciel', 'point', 'parcours-aide', 'lune-visite', 'horizon-question'];
const THEMES = process.env.THEMES?.split(',') ?? ['cyberpunk', 'clair', 'sombre'];
const DOSSIER = 'accessibilite';
const TOUCHER_MIN = 44;
const TOUCHER_GRAVE = 32;

const relever = (page, { toucher }) => page.evaluate(({ toucher, min, grave }) => {
  const notes = [];
  const decrire = (el) => {
    const id = el.id ? `#${el.id}` : '';
    const classe = typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/).slice(0, 2).join('.')}` : '';
    return `${el.tagName.toLowerCase()}${id}${classe}`;
  };
  const nomAccessible = (el) => {
    if (el.getAttribute('aria-label')?.trim()) return true;
    const par = el.getAttribute('aria-labelledby');
    if (par && par.split(/\s+/).some((i) => document.getElementById(i)?.textContent.trim())) return true;
    if (el.title?.trim()) return true;
    if (el.textContent.trim()) return true;
    if ([...el.querySelectorAll('img[alt]')].some((i) => i.alt.trim())) return true;
    if (el.labels?.length && [...el.labels].some((l) => l.textContent.trim())) return true;
    if (el.closest('label')?.textContent.trim()) return true;
    if (el.placeholder?.trim()) return true;
    return false;
  };
  const commandes = document.querySelectorAll('button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="tab"], [role="switch"], [role="slider"], [tabindex]:not([tabindex="-1"])');
  const vus = new Set();
  for (const el of commandes) {
    if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    if (el.closest('.maplibregl-ctrl-attrib, .maplibregl-canvas-container, [aria-hidden="true"]')) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
    const nom = decrire(el);
    if (!nomAccessible(el)) notes.push(`SANS NOM ${nom}`);
    // Une case ou un bouton radio caché sous son libellé : c'est le libellé qu'on touche
    const cible = el.matches('input[type="checkbox"], input[type="radio"]') ? (el.closest('label') ?? el) : el;
    const b = cible.getBoundingClientRect();
    if (toucher && Math.min(b.width, b.height) < min && !vus.has(cible)) {
      vus.add(cible);
      const taille = `${Math.round(b.width)}×${Math.round(b.height)}`;
      notes.push(`${Math.min(b.width, b.height) < grave ? 'TOUCHER PETIT' : 'toucher'} ${taille} ${decrire(cible)} « ${(cible.textContent || cible.getAttribute('aria-label') || '').trim().slice(0, 30)} »`);
    }
  }

  // Clavier : un élément qui se touche (curseur main) sans être une commande ne s'atteint pas au clavier
  const FOCALISABLE = 'button, a[href], input, select, textarea, summary, label, [tabindex]:not([tabindex="-1"])';
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('.maplibregl-map canvas, svg *') || el.matches(FOCALISABLE) || el.closest(FOCALISABLE)) continue;
    if (getComputedStyle(el).cursor !== 'pointer' || getComputedStyle(el.parentElement).cursor === 'pointer') continue;
    if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.bottom < 0 || r.top > innerHeight) continue;
    if (el.closest('.maplibregl-canvas-container, .maplibregl-marker')) continue;
    notes.push(`CLAVIER ${decrire(el)} « ${el.textContent.trim().slice(0, 30)} »`);
  }

  // Contraste du texte sur le premier fond opaque de ses ancêtres (les textes posés sur la carte sont ignorés)
  const lum = ([r, g, b]) => {
    const c = [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  // rgb(…) en 0–255, color(srgb …) de color-mix en 0–1
  const couleur = (texte) => {
    const m = texte.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0];
    const echelle = texte.startsWith('color(') ? 255 : 1;
    return { rgb: m.slice(0, 3).map((v) => v * echelle), a: m[3] ?? 1 };
  };
  const melange = (avant, fond) => avant.rgb.map((v, i) => v * avant.a + fond[i] * (1 - avant.a));
  const fondDe = (el) => {
    const couches = [];
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
      const s = getComputedStyle(n);
      const c = couleur(s.backgroundColor);
      // Image ou dégradé sans couleur de fond opaque dessous : le vrai fond est inconnu
      if (s.backgroundImage !== 'none' && c.a < 0.8) return null;
      if (c.a > 0) couches.push(c);
      // Panneau presque opaque (verre dépoli sur la carte) : sa couleur suffit
      if (c.a >= 0.8) break;
      if (n.id === 'map') return null;
    }
    if (!couches.length || couches[couches.length - 1].a < 0.8) return null;
    const base = couches[couches.length - 1].rgb;
    return couches.slice(0, -1).reduceRight((fond, c) => melange(c, fond), base);
  };
  const parcours = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const dejaVus = new Set();
  while (parcours.nextNode()) {
    const el = parcours.currentNode.parentElement;
    const texte = parcours.currentNode.textContent.trim();
    if (!texte || !el || dejaVus.has(el) || el.closest('script, style, svg, .maplibregl-ctrl-attrib')) continue;
    dejaVus.add(el);
    if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight || r.width === 0) continue;
    const s = getComputedStyle(el);
    const fond = fondDe(el);
    if (!fond) continue;
    const avant = couleur(s.color);
    const opacite = [...(function* () { for (let n = el; n; n = n.parentElement) yield Number(getComputedStyle(n).opacity); })()].reduce((a, b) => a * b, 1);
    const texteRgb = melange({ rgb: avant.rgb, a: avant.a * opacite }, fond);
    const [l1, l2] = [lum(texteRgb), lum(fond)].sort((a, b) => b - a);
    const ratio = (l1 + 0.05) / (l2 + 0.05);
    const taille = parseFloat(s.fontSize);
    const grand = taille >= 24 || (taille >= 18.66 && Number(s.fontWeight) >= 700);
    const seuil = grand ? 3 : 4.5;
    // Un texte de commande désactivée n'a pas d'exigence de contraste
    if (ratio < seuil && !el.closest('[disabled], [aria-disabled="true"]')) notes.push(`CONTRASTE ${ratio.toFixed(2)} (min ${seuil}) ${decrire(el)} « ${texte.slice(0, 40)} »`);
  }
  return notes;
}, { toucher, min: TOUCHER_MIN, grave: TOUCHER_GRAVE });

async function main() {
  const filtres = process.argv.slice(2);
  const noms = filtres.length ? ECRANS.map((e) => e.nom).filter((n) => filtres.some((f) => n.includes(f))) : PAR_DEFAUT;
  rmSync(DOSSIER, { recursive: true, force: true });
  mkdirSync(DOSSIER, { recursive: true });
  const serveur = await createServer({ server: { port: 5197, strictPort: false }, logLevel: 'silent' });
  await serveur.listen();
  const adresse = serveur.resolvedUrls.local[0];
  const navigateur = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const rapport = [];
  try {
    for (const theme of THEMES) {
      for (const [format, options] of Object.entries(FORMATS)) {
        for (const nom of noms) {
          const ecran = ECRANS.find((e) => e.nom === nom);
          if (!ecran) continue;
          const geo = ecran.position ? { geolocation: { longitude: ecran.position[0], latitude: ecran.position[1], accuracy: 10 } } : {};
          const contexte = await navigateur.newContext({ ...options, ...geo, locale: 'fr-FR', colorScheme: theme === 'clair' ? 'light' : 'dark', permissions: ecran.position ? ['geolocation'] : [] });
          await contexte.addInitScript(([th, vue]) => localStorage.setItem('montis.reglages', JSON.stringify({ langue: 'fr', theme: th, 'fond-montis-mode': 'jour', 'bienvenue-vue': vue })), [theme, !ecran.bienvenue]);
          const page = await contexte.newPage();
          try {
            await page.goto(`${adresse}${ecran.lien ?? ''}`, { waitUntil: 'load' });
            await page.waitForTimeout(4000);
            for (const action of ecran.actions) {
              await action(page);
              await page.waitForTimeout(500);
            }
            await page.waitForTimeout(2000);
            const notes = await relever(page, { toucher: format === 'telephone' });
            await page.screenshot({ path: `${DOSSIER}/${theme}-${format}-${nom}.png` });
            rapport.push(`${theme}/${format}/${nom}`, ...[...new Set(notes)].map((n) => `  ${n}`));
            console.log(`${theme}/${format}/${nom} : ${notes.length}`);
          } catch (e) {
            rapport.push(`${theme}/${format}/${nom}`, `  ÉTAPE ${e.message.split('\n')[0]}`);
          }
          writeFileSync(`${DOSSIER}/rapport.txt`, `${rapport.join('\n')}\n`);
          await contexte.close();
        }
      }
    }
  } finally {
    await navigateur.close();
    await serveur.close();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
