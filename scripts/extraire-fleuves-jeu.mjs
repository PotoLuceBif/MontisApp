// Fleuves du jeu Géographie (lot P.4f) : public/data/jeux/fleuves.json.
// Source : Natural Earth 1/10 000 000, axes des fleuves et des lacs, et son complément européen (domaine public).
// Fleuves du monde : une liste choisie de fleuves connus (MONDE), qu'ils soient très longs ou non. Fleuves d'un pays : ceux qui y coulent sur au moins
// DANS_PAYS km (ou le quart de leur longueur), pour les pays qui en ont au moins MIN_PAR_PAYS.
// Noms en français : le complément européen les donne ; pour les autres, la table NOMS_FR ci-dessous, écrite à la main.
// Usage : node scripts/extraire-fleuves-jeu.mjs (après extraire-pays-jeu.mjs) ; --liste : la liste des fleuves seulement
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const SOURCES = [
  ['https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_rivers_lake_centerlines.geojson', 'scripts/cache-fleuves-ne10m.geojson'],
  ['https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_rivers_europe.geojson', 'scripts/cache-fleuves-europe.geojson'],
];
// Noms anglais de Natural Earth des fleuves du monde
const MONDE = new Set([
  'Nile', 'Amazonas', 'Yangtze', 'Mississippi', 'Missouri', 'Yenisey', 'Huang', 'Ob', 'Irtysh', 'Paraná', 'Congo', 'Amur', 'Lena', 'Mekong',
  'Mackenzie', 'Niger', 'Volga', 'Murray', 'Darling', 'Danube', 'Ganges', 'Indus', 'Brahmaputra', 'Euphrates', 'Tigris', 'Zambezi', 'Orange',
  'Limpopo', 'Rio Grande', 'Colorado', 'Columbia', 'Yukon', 'Orinoco', 'São Francisco', 'Madeira', 'Tocantins', 'Uruguay',
  'Negro', 'Irrawaddy', 'Salween', 'Syr Darya', 'Amu Darya', 'Ural', 'Dnieper', 'Don', 'Rhine', 'Elbe', 'Vistula', 'Oder', 'Loire',
  'Rhône', 'Seine', 'Po', 'Tagus', 'Ebro', 'Thames', 'Dniester', 'Senegal', 'Blue Nile', 'White Nile', 'Kolyma', 'Ohio', 'Arkansas', 'Xi',
  'Okavango', 'Volta', 'Magdalena', 'Fraser', 'Nelson', 'Ucayali', 'Xingu', 'Kama', 'Pechora', 'Jordan', 'Tiber', 'Shannon', 'Douro', 'Garonne',
]);
const LONGUEUR_MIN = 120; // km : en dessous, trop petit pour le jeu
const DANS_PAYS = 80; // km
const MIN_PAR_PAYS = 6;
const MAX_PAR_PAYS = 25;
const GROUPE = 60; // km : deux tronçons du même nom plus éloignés appartiennent à deux fleuves (Colorado, Arc de Savoie et de Provence)
// Un même fleuve sous deux noms selon le pays traversé
const ALIAS = { Tajo: 'Tagus', Duero: 'Douro', 'Sénégal': 'Senegal', Maas: 'Meuse', Mosel: 'Moselle', Schelde: 'Scheldt', Rhein: 'Rhine', Donau: 'Danube' };
// Noms faux dans Natural Earth : la Conie y fait 258 km (elle en fait 30)
const EXCLUS = new Set(['Conie']);
// Nom anglais d'usage quand Natural Earth donne le nom local
const NOMS_EN = { Scheldt: 'Scheldt' };
const TOLERANCE = 0.02; // degrés (2 km environ), simplification des tracés

// Noms français des fleuves dont la source n'en donne pas (clé : nom anglais de Natural Earth)
export const NOMS_FR = {
  Nile: 'Nil', Amazonas: 'Amazone', Yangtze: 'Yangzi Jiang', Mississippi: 'Mississippi', Yenisey: 'Ienisseï', Huang: 'Fleuve Jaune',
  Ob: 'Ob', Parana: 'Paraná', Paraná: 'Paraná', Congo: 'Congo', Amur: 'Amour', Lena: 'Léna', Mekong: 'Mékong', Mackenzie: 'Mackenzie',
  Niger: 'Niger', Volga: 'Volga', Murray: 'Murray', Danube: 'Danube', Ganges: 'Gange', Indus: 'Indus', Brahmaputra: 'Brahmapoutre',
  Euphrates: 'Euphrate', Tigris: 'Tigre', Zambezi: 'Zambèze', Orange: 'Orange', Limpopo: 'Limpopo', 'St. Lawrence': 'Saint-Laurent',
  'Rio Grande': 'Rio Grande', Colorado: 'Colorado', Columbia: 'Columbia', Yukon: 'Yukon', Orinoco: 'Orénoque', 'São Francisco': 'São Francisco',
  Madeira: 'Madeira', Purus: 'Purus', Irrawaddy: 'Irrawaddy', Salween: 'Salouen', 'Syr Darya': 'Syr-Daria', 'Amu Darya': 'Amou-Daria',
  Ural: 'Oural', Dnieper: 'Dniepr', Don: 'Don', Rhine: 'Rhin', Elbe: 'Elbe', Vistula: 'Vistule', Oder: 'Oder', Thames: 'Tamise',
  Tagus: 'Tage', Ebro: 'Èbre', Po: 'Pô', Douro: 'Douro', Guadiana: 'Guadiana', Guadalquivir: 'Guadalquivir', Nelson: 'Nelson',
  Missouri: 'Missouri', Ohio: 'Ohio', Arkansas: 'Arkansas', Senegal: 'Sénégal', 'Blue Nile': 'Nil Bleu', 'White Nile': 'Nil Blanc',
  Kolyma: 'Kolyma', Indigirka: 'Indiguirka', Angara: 'Angara', Irtysh: 'Irtych', Tocantins: 'Tocantins', Uruguay: 'Uruguay',
  Paraguay: 'Paraguay', Magdalena: 'Magdalena', Kama: 'Kama', Pechora: 'Petchora', Dniester: 'Dniestr', 'Northern Dvina': 'Dvina du Nord',
  'Western Dvina': 'Dvina occidentale', Neman: 'Niémen', Vyatka: 'Viatka', Oka: 'Oka', Darling: 'Darling', 'Red River': 'Rivière Rouge',
  Xi: 'Xi Jiang', Godavari: 'Godavari', Krishna: 'Krishna', Narmada: 'Narmada', Chao: 'Chao Phraya', Ubangi: 'Oubangui', Kasai: 'Kasaï',
  Okavango: 'Okavango', Jubba: 'Djouba', Shebelle: 'Chébéli', Benue: 'Bénoué', Volta: 'Volta', Vaal: 'Vaal', Saskatchewan: 'Saskatchewan',
  Fraser: 'Fraser', Snake: 'Snake', Tennessee: 'Tennessee', Platte: 'Platte', 'Rio Negro': 'Rio Negro', Japurá: 'Japurá', Juruá: 'Juruá',
  Xingu: 'Xingu', Tapajós: 'Tapajós', Araguaia: 'Araguaia', Ucayali: 'Ucayali', Marañón: 'Marañón', Beni: 'Beni', Mamoré: 'Mamoré',
  Pilcomayo: 'Pilcomayo', Bermejo: 'Bermejo', Sutlej: 'Sutlej', Helmand: 'Helmand', Kura: 'Koura', Aras: 'Araxe', Tarim: 'Tarim',
  Songhua: 'Songhua', Liao: 'Liao', Selenge: 'Selenga', Vilyuy: 'Vilioui', Aldan: 'Aldan', Olenyok: 'Olenek', Yana: 'Iana',
  Khatanga: 'Khatanga', Taz: 'Taz', Tobol: 'Tobol', Ishim: 'Ichim', Anadyr: 'Anadyr', Churchill: 'Churchill', Back: 'Back',
  Thelon: 'Thelon', Peace: 'Peace', Athabasca: 'Athabasca', Liard: 'Liard', Porcupine: 'Porcupine', Tanana: 'Tanana', Kuskokwim: 'Kuskokwim',
  Brazos: 'Brazos', Pecos: 'Pecos', Canadian: 'Canadian', Cimarron: 'Cimarron', Wabash: 'Wabash', Cumberland: 'Cumberland',
  Shannon: 'Shannon', Severn: 'Severn', Seine: 'Seine', Loire: 'Loire', Rhône: 'Rhône', Garonne: 'Garonne', Dordogne: 'Dordogne',
  Meuse: 'Meuse', Moselle: 'Moselle', Scheldt: 'Escaut', Saar: 'Sarre', Main: 'Main', Weser: 'Weser', Inn: 'Inn', Drava: 'Drave', Sava: 'Save', Tisza: 'Tisza',
  Prut: 'Prout', Siret: 'Siret', Morava: 'Morava', Mureș: 'Mureș', Warta: 'Warta', Bug: 'Bug', 'Southern Bug': 'Boug du Sud',
  Negro: 'Rio Negro', Jordan: 'Jourdain', Tiber: 'Tibre', Desna: 'Desna', Pripyat: 'Pripiat', Kemijoki: 'Kemijoki', Glomma: 'Glomma', 'Dal': 'Dalälven', Ångermanälven: 'Ångermanälven',
};

const km = ([a, b], [c, d]) => {
  const r = Math.PI / 180;
  const h = Math.sin(((d - b) * r) / 2) ** 2 + Math.cos(b * r) * Math.cos(d * r) * Math.sin(((c - a) * r) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
};
const longueur = (lignes) => lignes.reduce((t, l) => t + l.slice(1).reduce((s, p, i) => s + km(l[i], p), 0), 0);
const lignesDe = (g) => (g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []);

// Douglas-Peucker en degrés (suffisant à cette échelle)
function simplifier(ligne, tol) {
  if (ligne.length < 3) return ligne;
  const garde = new Uint8Array(ligne.length);
  garde[0] = garde[ligne.length - 1] = 1;
  const pile = [[0, ligne.length - 1]];
  while (pile.length) {
    const [a, b] = pile.pop();
    const [x1, y1] = ligne[a];
    const [x2, y2] = ligne[b];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const l2 = dx * dx + dy * dy || 1e-12;
    let max = 0;
    let indice = -1;
    for (let i = a + 1; i < b; i += 1) {
      const [x, y] = ligne[i];
      const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / l2));
      const d = Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
      if (d > max) { max = d; indice = i; }
    }
    if (max > tol) {
      garde[indice] = 1;
      pile.push([a, indice], [indice, b]);
    }
  }
  return ligne.filter((_, i) => garde[i]);
}

// Point dans un multipolygone (pays.json : Polygon ou MultiPolygon)
function dansAnneau([x, y], anneau) {
  let dedans = false;
  for (let i = 0, j = anneau.length - 1; i < anneau.length; j = i++) {
    const [xi, yi] = anneau[i];
    const [xj, yj] = anneau[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dedans = !dedans;
  }
  return dedans;
}
const polygones = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);
const dansPays = (p, g) => polygones(g).some(([ext, ...trous]) => dansAnneau(p, ext) && !trous.some((t) => dansAnneau(p, t)));

for (const [adresse, cache] of SOURCES) if (!existsSync(cache)) await writeFile(cache, await (await fetch(adresse)).text());
const [monde, europe] = await Promise.all(SOURCES.map(async ([, cache]) => JSON.parse(await readFile(cache, 'utf8')).features));

// Tronçons regroupés par nom, puis séparés quand deux groupes du même nom sont loin l'un de l'autre
function regrouper(troncons, source) {
  const parNom = new Map();
  for (const f of troncons) {
    const p = f.properties;
    const brut = (p.name_en || p.name)?.replace(/\s+/g, ' ').trim();
    const nom = ALIAS[brut] ?? brut;
    if (!nom) continue;
    if (!parNom.has(nom)) parNom.set(nom, []);
    parNom.get(nom).push({ lignes: lignesDe(f.geometry), fr: p.name_fr || null, local: p.name || nom });
  }
  const fleuves = [];
  for (const [nom, liste] of parNom) {
    const groupes = [];
    for (const t of liste) {
      const bouts = t.lignes.flatMap((l) => [l[0], l[l.length - 1]]);
      const proches = groupes.filter((g) => g.bouts.some((a) => bouts.some((b) => km(a, b) < GROUPE)));
      const groupe = { nom, fr: t.fr, local: t.local, lignes: [...t.lignes], bouts: [...bouts], source };
      for (const g of proches) {
        groupe.lignes.push(...g.lignes);
        groupe.bouts.push(...g.bouts);
        groupe.fr ??= g.fr;
        groupes.splice(groupes.indexOf(g), 1);
      }
      groupes.push(groupe);
    }
    fleuves.push(...groupes);
  }
  return fleuves.map((f) => ({ ...f, longueur: longueur(f.lignes) }));
}

const principaux = regrouper(monde, 'monde');
const deLEurope = regrouper(europe, 'europe');
// Le complément européen ajoute ses rivières absentes, et donne le nom français de celles qui y sont déjà
for (const e of deLEurope) {
  const meme = principaux.find((f) => f.nom === e.nom && f.bouts.some((a) => e.bouts.some((b) => km(a, b) < 200)));
  if (meme) meme.fr ??= e.fr;
  else principaux.push(e);
}
const tous = principaux.filter((f) => f.longueur >= LONGUEUR_MIN || (MONDE.has(f.nom) && f.longueur >= 40));

if (process.argv.includes('--liste')) {
  for (const f of tous.filter((x) => MONDE.has(x.nom)).sort((a, b) => b.longueur - a.longueur)) {
    console.log(`${Math.round(f.longueur)} km\t${f.nom}\t${f.fr ?? NOMS_FR[f.nom] ?? '— (sans nom français)'}`);
  }
  const trouves = new Set(tous.map((x) => x.nom));
  console.log('Absents :', [...MONDE].filter((n) => !trouves.has(n)).join(', '));
  process.exit(0);
}

const pays = JSON.parse(await readFile('public/data/jeux/pays.json', 'utf8')).features;
// Deux fleuves du même nom (Colorado des États-Unis et d'Argentine) : le monde ne garde que le plus long
const plusLong = new Map();
for (const f of tous) if (!plusLong.has(f.nom) || plusLong.get(f.nom).longueur < f.longueur) plusLong.set(f.nom, f);
const fleuves = [];
for (const f of tous) {
  const fr = f.fr ?? NOMS_FR[f.nom] ?? null;
  // Un fleuve du monde sans nom français n'est pas posé (l'anglais de Natural Earth n'est pas toujours le nom d'usage)
  const enMonde = MONDE.has(f.nom) && fr && f === plusLong.get(f.nom);
  // Longueur dans chaque pays, par points tous les 5 km environ
  const parPays = new Map();
  for (const l of f.lignes) {
    for (let i = 1; i < l.length; i += 1) {
      const d = km(l[i - 1], l[i]);
      const n = Math.max(1, Math.round(d / 5));
      for (let k = 0; k < n; k += 1) {
        const t = (k + 0.5) / n;
        const p = [l[i - 1][0] + t * (l[i][0] - l[i - 1][0]), l[i - 1][1] + t * (l[i][1] - l[i - 1][1])];
        const ici = pays.find((c) => dansPays(p, c.geometry));
        // Seulement dans l'emprise principale du pays : la France des jeux est la métropole, pas la Guyane
        const [o, su, e, no] = ici?.properties.emprise ?? [];
        if (ici && p[0] >= o && p[0] <= e && p[1] >= su && p[1] <= no) parPays.set(ici.properties.code, (parPays.get(ici.properties.code) ?? 0) + d / n);
      }
    }
  }
  const codes = [...parPays].filter(([, l]) => l >= DANS_PAYS).sort((a, b) => b[1] - a[1]).map(([c]) => c);
  if (!enMonde && !codes.length) continue;
  fleuves.push({
    fr: fr ?? f.local,
    en: NOMS_EN[f.nom] ?? f.nom,
    longueur: Math.round(f.longueur),
    pays: codes,
    monde: Boolean(enMonde),
    dans: parPays,
    lignes: f.lignes.map((l) => simplifier(l, TOLERANCE).map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100])).filter((l) => l.length > 1),
  });
}
fleuves.sort((a, b) => b.longueur - a.longueur);
fleuves.forEach((f, id) => { f.id = id; });

// Dans un pays, ses fleuves par longueur parcourue chez lui ; un seul par nom (le Rhin en deux tronçons)
const parPays = {};
const dejaNommes = {};
const parcours = (f, code) => f.dans.get(code) ?? 0;
for (const code of new Set(fleuves.flatMap((f) => f.pays))) {
  for (const f of fleuves.filter((x) => x.pays.includes(code)).sort((a, b) => parcours(b, code) - parcours(a, code))) {
    (dejaNommes[code] ??= new Set());
    if (dejaNommes[code].has(f.fr) || EXCLUS.has(f.fr)) continue;
    dejaNommes[code].add(f.fr);
    (parPays[code] ??= []).push(f.id);
  }
}
for (const code of Object.keys(parPays)) {
  parPays[code] = parPays[code].slice(0, MAX_PAR_PAYS);
  if (parPays[code].length < MIN_PAR_PAYS) delete parPays[code];
}
const gardes = new Set([...fleuves.filter((f) => f.monde).map((f) => f.id), ...Object.values(parPays).flat()]);
const sortie = {
  source: 'Natural Earth (domaine public)',
  fleuves: fleuves.filter((f) => gardes.has(f.id)).map(({ id, fr, en, longueur: l, pays: p, lignes }) => ({ id, fr, en, longueur: l, pays: p, lignes })),
  monde: fleuves.filter((f) => f.monde).map((f) => f.id),
  parPays,
};
await writeFile('public/data/jeux/fleuves.json', JSON.stringify(sortie));
console.log(`${sortie.fleuves.length} fleuves, ${sortie.monde.length} du monde, ${Object.keys(parPays).length} pays : ${Object.entries(parPays).map(([c, l]) => `${c} ${l.length}`).join(', ')}`);
