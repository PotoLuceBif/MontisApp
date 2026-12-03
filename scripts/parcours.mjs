// Passe fiabilité (lots B.1 et B.2) : déroule les parcours d'utilisation, au format téléphone et
// ordinateur, dans plusieurs conditions de réseau, et relève ce qui cloche.
//
//   node scripts/parcours.mjs              tous les parcours
//   node scripts/parcours.mjs vol jeux     seulement ces parcours
//
// Conditions (téléphone) : normal, réseau coupé puis rétabli, réseau lent (4 s par requête).
// Ordinateur : normal. Après le cas normal : panneaux mélangés (Météo, Carte), puis passage en anglais.
// Relevé dans parcours/rapport.txt : erreurs JavaScript, erreurs de console, messages techniques à
// l'écran, chargements encore affichés après l'attente, textes restés en français.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import { ECRANS, FORMATS, changerLangue, textesVisibles, RESSEMBLE_AU_FRANCAIS, BULLETIN_SIMULE } from './captures.mjs';
import { archiveSimulee, previsionsSimulees } from './meteo-simulee.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const PARCOURS = {
  // PARCOURS_ECRANS=a,b : seulement ces écrans
  rando: ['randonnee', 'parcours-aide', 'parcours-quitter', 'parcours-preferences-rando', 'parcours-lecture-trajet', 'combine-parcours-carte', 'guidage', 'guidage-rejoindre', 'guidage-poche', 'guidage-resume'],
  vol: ['parapente', 'parapente-sites-carte', 'parapente-terrain', 'parapente-terrain-balise', 'parapente-balise-ffvl', 'parapente-plafonds', 'combine-portee-meteo'],
  skirando: ['ski-rando', 'ski-rando-itineraires', 'ski-rando-creer', 'ski-rando-bulletin', 'ski-rando-bulletin-carte', 'visite-bulletin'],
  meteo: ['meteo', 'meteo-recherche', 'meteo-frise', 'meteo-radar', 'meteo-vent', 'meteo-vent-profil', 'meteo-vent-pastille-ouvre', 'point'],
  sortie: ['traces-sorties-vide', 'traces-sorties', 'traces-sortie', 'traces-lecture', 'traces-meteo', 'traces-parcours'],
  partage: ['partage-menu', 'partage-point', 'partage-lien-point', 'partage-lien-vue', 'partage-lien-parcours', 'partage-lien-illisible'],
  jeux: ['jeux', 'jeux-drapeaux-reponse', 'jeux-ou-ville-reponse', 'jeux-liste', 'jeux-capitales-fin', 'jeux-fiche'],
  // Arrivées après la passe du 27 novembre 2026 (planètes, jeux Forme et Surface, sortie libre)
  nouveautes: ['espace-bande', 'espace-jupiter', 'globe-planete-bulle', 'globe-planete-verifier', 'jeux-forme-reponse', 'jeux-surface-rang-reponse', 'jeux-surface-fin', 'sortie-libre', 'sortie-libre-position', 'sortie-libre-resume'],
  espace: ['globe-nuit', 'globe-ciel-lune', 'globe-lune-bulle', 'lune-visite', 'lune-visite-fiche', 'lune-visite-retour-terre', 'horizon-question', 'panorama', 'panorama-fiche', 'ciel-sol'],
};
// PARCOURS_CONDITIONS=coupe,normal : seulement ces conditions (vérifier une correction)
const SEULES = process.env.PARCOURS_CONDITIONS?.split(',');
const CONDITIONS = Object.fromEntries(Object.entries({ telephone: ['normal', 'coupe', 'lent'], ordinateur: ['normal'] })
  .map(([format, liste]) => [format, liste.filter((c) => !SEULES || SEULES.includes(c))]));
const DOSSIER = 'parcours';
const TECHNIQUE = /Failed to fetch|NetworkError|TypeError|ReferenceError|undefined|\bNaN\b|\[object|Load failed|AbortError|TimeoutError|signal is aborted|Unexpected token|SyntaxError|is not a function|Invalid Date|Infinity/;

// Ce qui est visible et ressemble à un chargement ou à un message technique
const releverEcran = (page) => page.evaluate((motif) => {
  const technique = new RegExp(motif);
  const vus = { technique: new Set(), attente: new Set() };
  const parcours = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (parcours.nextNode()) {
    const el = parcours.currentNode.parentElement;
    const texte = parcours.currentNode.textContent.trim();
    if (!texte || !el || el.closest('script, style, svg') || !el.checkVisibility()) continue;
    if (technique.test(texte)) vus.technique.add(texte.slice(0, 120));
    if (/…$/.test(texte) && texte.length < 40 && !texte.includes(",") && !el.closest('input, textarea')) vus.attente.add(texte);
  }
  for (const el of document.querySelectorAll('[class*="attente"], .en-chargement')) {
    if (el.checkVisibility()) vus.attente.add(`<${el.className}>`);
  }
  return { technique: [...vus.technique], attente: [...vus.attente] };
}, TECHNIQUE.source);

const melanger = async (page) => {
  for (const s of ['#outil-rapide-bouton-meteo', '#outil-rapide-bouton-carte']) {
    await page.evaluate((sel) => document.querySelector(sel)?.click(), s);
    await page.waitForTimeout(1500);
  }
  await page.evaluate(() => document.querySelector('#outil-rapide-bouton-carte')?.click());
  await page.waitForTimeout(800);
};

async function couper(page, contexte, coupe) {
  contexte.horsLigne = coupe;
  if (coupe && !contexte.routeCoupure) {
    contexte.routeCoupure = true;
    // Les relais (/api/) passent par le réseau en production : coupés aussi
    await page.route((url) => !/localhost|127\.0\.0\.1/.test(url.host) || url.pathname.startsWith('/api/'), (r) => (contexte.horsLigne ? r.abort('internetdisconnected') : r.fallback()));
  }
  await page.evaluate((c) => { window.__horsLigne = c; window.dispatchEvent(new Event(c ? 'offline' : 'online')); }, coupe);
}

async function main() {
  const filtres = process.argv.slice(2);
  const ecransVoulus = process.env.PARCOURS_ECRANS?.split(',');
  const choisis = Object.entries(PARCOURS).filter(([nom]) => !filtres.length || filtres.includes(nom))
    .map(([nom, liste]) => [nom, liste.filter((e) => !ecransVoulus || ecransVoulus.includes(e))]).filter(([, liste]) => liste.length);
  rmSync(DOSSIER, { recursive: true, force: true });
  mkdirSync(DOSSIER, { recursive: true });

  const serveur = await createServer({ server: { port: 5198, strictPort: false }, logLevel: 'silent' });
  await serveur.listen();
  const adresse = serveur.resolvedUrls.local[0];
  const navigateur = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const rapport = [];
  const ecrire = () => writeFileSync(`${DOSSIER}/rapport.txt`, `${rapport.join('\n')}\n`);

  try {
    for (const [nomParcours, noms] of choisis) {
      for (const [format, options] of Object.entries(FORMATS)) {
        for (const condition of CONDITIONS[format]) {
          for (const nom of noms) {
            const ecran = ECRANS.find((e) => e.nom === nom);
            if (!ecran) { rapport.push(`?? écran inconnu ${nom}`); continue; }
            const etiquette = `${nomParcours}/${format}/${condition}/${nom}`;
            const notes = [];
            const geo = ecran.position ? { geolocation: { longitude: ecran.position[0], latitude: ecran.position[1], accuracy: 10 } } : {};
            const contexte = await navigateur.newContext({ ...options, ...geo, locale: 'fr-FR', permissions: ['clipboard-read', 'clipboard-write', ...(ecran.position ? ['geolocation'] : [])] });
            await contexte.addInitScript(() => { delete Navigator.prototype.share; });
            // Réseau coupé : seuls les services extérieurs tombent, les fichiers de l'appli restent servis
            // (comme le service worker en production, inactif en développement)
            await contexte.addInitScript(() => Object.defineProperty(Navigator.prototype, 'onLine', { get: () => !window.__horsLigne, configurable: true }));
            await contexte.addInitScript(([mode, vue]) => localStorage.setItem('montis.reglages', JSON.stringify({ langue: 'fr', 'fond-montis-mode': mode, 'bienvenue-vue': vue })), [ecran.fond ?? 'jour', !ecran.bienvenue]);
            const page = await contexte.newPage();
            page.on('pageerror', (e) => notes.push(`ERREUR ${e.message}`));
            page.on('console', (m) => {
              if (m.type() !== 'error') return;
              const texte = m.text();
              if (/Failed to load resource|net::ERR_|ERR_INTERNET_DISCONNECTED|status of 4\d\d|status of 5\d\d/.test(texte)) return;
              notes.push(`CONSOLE ${texte.slice(0, 200)}`);
            });
            if (ecran.simuler) {
              await page.route(/api\.open-meteo\.com\/v1\/forecast/, (r) => (condition === 'coupe' && contexte.horsLigne ? r.abort('internetdisconnected') : r.fulfill({ json: previsionsSimulees(r.request().url()) })));
              await page.route(/archive-api\.open-meteo\.com\/v1\/archive/, (r) => (condition === 'coupe' && contexte.horsLigne ? r.abort('internetdisconnected') : r.fulfill({ json: archiveSimulee(r.request().url()) })));
            }
            if (ecran.bulletin) {
              await page.route(/eaws_bulletins\/(\d{4}-\d\d-\d\d)\/$/, (r) => {
                const [, date] = /(\d{4}-\d\d-\d\d)\/$/.exec(r.request().url());
                r.fulfill({ body: `<a href="./${date}-FR.json">FR</a>`, contentType: 'text/html', headers: { 'access-control-allow-origin': '*' } });
              });
              await page.route(/eaws_bulletins\/\d{4}-\d\d-\d\d\/\d{4}-\d\d-\d\d-FR\.json$/, (r) => r.fulfill({ body: BULLETIN_SIMULE, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' } }));
            }
            if (condition === 'lent') {
              await page.route((url) => !/localhost|127\.0\.0\.1/.test(url.host), async (r) => {
                await new Promise((fin) => setTimeout(fin, 4000));
                await r.fallback().catch(() => {});
              });
            }
            try {
              await page.goto(`${adresse}${ecran.lien ?? ''}`, { waitUntil: 'load' });
              await page.waitForTimeout(condition === 'lent' ? 8000 : 4000);
              if (condition === 'coupe') await couper(page, contexte, true);
              for (const action of ecran.actions) {
                await Promise.race([action(page), new Promise((_, non) => setTimeout(() => non(new Error('action bloquée 40 s')), 40000))]);
                await page.waitForTimeout(600);
              }
            } catch (e) {
              notes.push(`ÉTAPE ${e.message.split('\n')[0]}`);
            }
            // Laisse le temps aux délais des requêtes (15 s) : un chargement encore là ensuite ne finira pas
            await page.waitForTimeout(condition === 'normal' ? 3000 : 17000);
            const fichier = `${DOSSIER}/${nomParcours}-${format}-${condition}-${nom}.png`;
            await page.screenshot({ path: fichier }).catch(() => {});
            let vu = await releverEcran(page).catch(() => ({ technique: [], attente: [] }));
            vu.technique.forEach((t) => notes.push(`TECHNIQUE « ${t} »`));
            if (condition !== 'normal') vu.attente.forEach((t) => notes.push(`ATTENTE ${t}`));

            if (condition === 'coupe') {
              await couper(page, contexte, false);
              await page.waitForTimeout(10000);
              await page.screenshot({ path: fichier.replace('-coupe-', '-retabli-') }).catch(() => {});
              vu = await releverEcran(page).catch(() => ({ technique: [], attente: [] }));
              vu.technique.forEach((t) => notes.push(`RÉTABLI TECHNIQUE « ${t} »`));
              vu.attente.forEach((t) => notes.push(`RÉTABLI ATTENTE ${t}`));
            }
            if (condition === 'normal') {
              const avant = await textesVisibles(page).catch(() => []);
              await changerLangue(page, 'en').catch((e) => notes.push(`LANGUE ${e.message}`));
              await page.waitForTimeout(800);
              const apres = new Set(await textesVisibles(page).catch(() => []));
              avant.filter((t) => apres.has(t) && t !== 'Français' && RESSEMBLE_AU_FRANCAIS.test(t)).forEach((t) => notes.push(`FRANÇAIS « ${t.slice(0, 100)} »`));
              await page.screenshot({ path: fichier.replace('-normal-', '-anglais-') }).catch(() => {});
              await melanger(page).catch((e) => notes.push(`MÉLANGE ${e.message}`));
              await page.waitForTimeout(1500);
              await page.screenshot({ path: fichier.replace('-normal-', '-melange-') }).catch(() => {});
            }
            rapport.push(etiquette, ...[...new Set(notes)].map((n) => `  ${n}`));
            console.log(`${etiquette}${notes.length ? ` : ${notes.length}` : ''}`);
            ecrire();
            await contexte.close();
          }
        }
      }
    }
  } finally {
    await navigateur.close();
    await serveur.close();
    ecrire();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
