# Passe fiabilité avant la 1.0 beta (lots B.1 à B.5)

Commencée le 27 novembre 2026, branche `fiabilite-beta`. Aucune nouvelle fonction : rendre l'appli robuste, sans bug, claire et accessible.

## Méthode

Deux scripts, qui réutilisent les écrans de `scripts/captures.mjs` (devenu importable) :

- `node scripts/parcours.mjs [rando vol skirando meteo sortie partage jeux espace]` déroule huit parcours d'utilisation (57 écrans) au format téléphone et ordinateur. Téléphone : normal, réseau coupé puis rétabli (services extérieurs et relais `/api/` coupés, fichiers de l'appli servis comme par le service worker), réseau lent (4 s par requête). Après le cas normal : panneaux mélangés (Météo puis Carte), puis passage en anglais. Relève erreurs JavaScript, erreurs de console, messages techniques à l'écran, chargements encore affichés après 17 s, textes restés en français. Résultat dans `parcours/` (ignoré par git). `PARCOURS_CONDITIONS=coupe` et `PARCOURS_ECRANS=a,b` restreignent la série.
- `node scripts/accessibilite.mjs [écrans]` passe les écrans principaux en thèmes Montis, clair et sombre (`THEMES=clair` pour un seul) : commandes sans nom pour un lecteur d'écran, zones de toucher sous 44 px (téléphone), contrastes du texte (WCAG AA), éléments cliquables hors d'atteinte du clavier. Résultat dans `accessibilite/`.

Une série à la fois : chacune lance son serveur de développement, une modification de `src/` pendant une série la perturbe.

## Constats et corrections

**B.1 Robustesse**
- Retour du réseau : rien ne se relançait (seuls le fond et la géologie écoutaient). Vol libre restait sans balises ni terrains jusqu'à la prochaine actualisation (5 min), Météo locale sur « Hors ligne : aucune prévision », l'analyse du vent sur « Vent indisponible », le ski de rando sur « Bulletin indisponible : pas de réseau », la météo d'une sortie aussi. Nouveau `auRetourDuReseau(action)` dans `hors-ligne.js` (événement `reseau-change`), branché dans Vol libre, prévisions et radar, carte et volume du vent, profil, plafonds, avalanches ici et bulletin, fiche du point (météo, eau, géologie), météo d'une sortie et Horizon : ce qui a échoué se relance seul.
- Horizon ouvert sans réseau restait sur « Recherche de ta position… » sans fin, vue vide. Il affiche maintenant le lieu choisi, dit « Relief indisponible : pas de réseau », et se charge au retour du réseau.
- Tuiles : MapLibre redemande lui-même celles qui ont échoué ; un `refreshTiles` forcé, essayé, effaçait le fond de la zone vue hors ligne (retiré).

**B.2 Bugs**
- Échelle de la carte posée sur la pastille de l'activité (téléphone, hors ligne, guidage) : elle évite maintenant pastilles des couches et du réseau.
- Console : échecs réseau attendus (prévisions, radar, vent, tuiles en ligne) en avertissement, plus en erreur.
- Langue : chiffres du guidage (distance, temps, arrivée) et dates des phases de la Lune ne suivaient pas un changement de langue ; crédits du fond « Données © OpenStreetMap » en français en dur (point ouvert connu), maintenant sans mot.

**B.3 Clarté**
- « Vous êtes plus près » (analyse du vent) → « Tu es plus près ».
- Sortie : « Pauses 1 · 10 min » → « 1 pause · 10 min ».

**B.4 Accessibilité**
- Aucun bouton sans nom (la poignée des feuilles est volontairement cachée aux lecteurs d'écran, doublon de Réduire), rien d'inaccessible au clavier.
- Contrastes : aucun texte sous le seuil sur les écrans mesurés, dans les trois thèmes (premières mesures fausses : couleurs `color(srgb …)` mal lues par le script, corrigé).
- Zones de toucher : au doigt (`pointer: coarse`), les petits boutons gardent leur dessin mais leur zone d'appui s'élargit (croix et réductions des panneaux, retour, loupe, 2D/3D, ✕ des pastilles, couleurs d'accent, retour et « Revoir la présentation » des Paramètres, croix de la fiche, « Maintenant », lieu de Soleil et Lune).
- Mouvement réduit : la règle générale existait ; les animations en boucle s'arrêtent maintenant aussi.

## Horizon (29 novembre 2026, demande du propriétaire : « la ligne de relief fait des marches »)

Reproduit au Brévent : à certains caps, la ligne d'horizon plongeait jusqu'au premier plan puis remontait. Causes, toutes corrigées :
- **Fausse bosse au premier plan** : le relief lu à 50 m était 3 m au-dessus des yeux, soit 3,4°, plus haut en angle que la chaîne du Mont-Blanc à 15 km. Le calcul la prenait pour l'horizon dans les seuls caps où elle existait. Ces 3 m sont dans l'imprécision des tuiles : le relief qui cache est maintenant abaissé de 10 m (`IMPRECISION_RELIEF`), négligeable au loin (0,04° à 15 km). Des sommets cachés à tort réapparaissent (Pointe Whymper, Dôme de Rochefort…).
- **Ligne dessinée depuis la caméra 3D**, 20 m au-dessus des yeux : une crête proche tombait loin sous l'horizon. Les crêtes se dessinent depuis les vrais yeux.
- **Hauteur des yeux qui bougeait pendant le calcul** : la 3D relevait `observateur.altitude` pendant que les crêtes se calculaient cap par cap. La caméra a maintenant sa propre hauteur (`camera`) ; celle des calculs ne bouge plus.
- **Yeux sous le relief lissé** : l'altitude du point était lue au zoom 13, le relief autour au zoom 12, plus lissé, qui pouvait passer au-dessus des yeux au fond d'une vallée. Les yeux sont posés au-dessus des deux.
- **Changement brusque de précision** à 6 et 25 km (zooms 12, 10, 9) : fondu sur les derniers 20 % de chaque zone (`poidsZones`).
- **Pas d'échantillonnage plus large qu'un pixel du relief au loin** (830 m à 100 km pour des pixels de 210 m) : le haut d'une crête lointaine était tantôt attrapé, tantôt sauté. Le pas ne dépasse plus un pixel (`pasRayon`).
- Vue au sol : la position d'un astre après la fin de sa trajectoire rendait le premier point au lieu du dernier (`astreA`).

Vérifié sur 720 caps depuis le Brévent, Chamonix, l'Aiguille du Midi, Argentière, le Semnoz, Annecy et la Vallée Blanche : plus aucun saut d'horizon de plus de 1,5° entre deux caps voisins (sauf un vrai bord d'épaulement au Brévent), environ 1,3 s de calcul par lieu sur ordinateur.

## Nouveautés du 28 novembre au 3 décembre (passe du 3 décembre 2026, branche robustesse-nouveautes)

Parcours `nouveautes` de `scripts/parcours.mjs` (planètes et Espace, jeux Forme et Surface, sortie libre : 10 écrans, téléphone et ordinateur, normal, coupé puis rétabli, lent, anglais). Aucune erreur JavaScript, rien de figé ni de chargement sans fin en réseau coupé ou lent.
- Textes qui ne suivaient pas la langue : type de la sortie libre en tête de son panneau, chiffres, missions et visibilité de la bulle d'une planète.
- Lune de la NASA (bande Espace, flèche de la Lune, ciel) demandée sans délai : passe par `requete()`.
- Écran `espace-jupiter` qui attendait la ligne de visibilité, remplacée par « Vérifier ».
- Ménage : 16 clés de traduction et 4 classes CSS mortes retirées (anciens onglets du fond de carte, anciennes cartes d'Explorer, barre d'onglets masquable).
- Écartés : textes d'une partie de jeu ou du résumé de fin d'une sortie (Paramètres pas atteignables pendant ces écrans), résultats de Photon (noms de lieux).

## B.3 Clarté, première partie (3 décembre 2026, branche clarte-b3)

Relecture « en débutant » de 22 écrans principaux (accueil, présentation, onglets, chaque activité, Météo, Carte, Traces vides, Jeux, Espace, Paramètres, fiche du point) et des textes (`fr.json`) : aucun vouvoiement ni « ... » ; 17 apostrophes droites harmonisées (’), une ponctuation collée.
- Panneau d'activité : la section « Préparer » répétait le titre du panneau, devenue « Itinéraire » ; champ de recherche d'itinéraire coupé (« Itinéraire balisé : GR 20, TMB… ») ; « Mes parcours » vide dit ce qui viendra là.
- Relief : « Pentes · Orientation » éteints disent ce que fait chacun.
- États vides qui disent quoi faire : Traces (importer ou « Démarrer une sortie »), parcours (« Créer un parcours »), recherche dans la zone (déplacer, dézoomer, relancer), zones hors ligne (« Télécharger une zone »).
- Présentation : « Globe » devenu Espace (planètes, galaxies), nouveaux jeux cités.
- Écrans profonds relus (éditeur de parcours, guidage et son résumé, fiches d'un terrain et d'une balise, analyse du vent, plafonds, vue d'une sortie, visite) : « Ranger dans » caché pendant le guidage ; résumé d'une trace coupée en une phrase claire (« La trace s’est interrompue 2 fois… »). Décidé avec le propriétaire : vitesses de lecture d'une sortie en « Lent · Normal · Rapide » avec la durée du replay (1 min 30, 40 s, 15 s, quelle que soit la longueur ; le facteur « ×460 » en bulle) ; balise par vent nul : « Calme », sans flèche.
- Régression trouvée en passant : le ménage du matin avait cassé le style de tous les boutons segmentés (`.segments button button`), rétabli.

## B.4 Accessibilité, fin (3 décembre 2026, branche acces-b4)

Au doigt seulement (`pointer: coarse`), sans rien changer à l'œil : lignes à case (toute la ligne cochait déjà, toutes les cases sont dans leur étiquette, mais une ligne sans sous-titre ne faisait que 27 px) élargies de 8 px en haut et en bas ; curseurs natifs passés de 16 à 44 px de haut, marges négatives pour garder la mise en page ; liens dans les textes (« EAWS », « FFVL ») élargis d'une zone invisible. Restent : texte agrandi par le téléphone et vrai lecteur d'écran, sur appareil.

## B.5 Recette (4 décembre 2026, branche recette-beta)

Série complète : 338 écrans × 2 formats (676 captures), **aucune erreur JavaScript** ; textes restés en français : faux positifs connus (noms propres, bulletins, pays d'une partie, crédits). 10 écrans en échec, tous passagers (relief et services injoignables pendant la série) ou dus aux sorties personnelles absentes de la copie de travail (`traces-exemple`) ; relancés, ils passent. Trouvé et corrigé : la photo d'une planète manquait dans sa bulle sur un appareil lent ; une série de captures s'arrêtait au premier écran en échec (il est maintenant noté et la série continue).

Mesures (`npm run mesures -- beta`, 4G lente simulée), comparées au lot 0.8 (24 novembre) :

| | 24 novembre | 4 décembre |
|---|---|---|
| Première visite : interface utilisable | 5,6 s | 5,9 s |
| Première visite : carte complète | 16,9 s | 17,8 s (tuiles du vrai réseau, ± 2 s) |
| Code de Montis avant l'interface | 455 Ko | 483 Ko (+6 % : planètes, Horizon, jeux, sortie libre) |
| Seconde visite : interface | 1,43 s | 1,96 s |
| Mémoire au démarrage | 8,0 Mo | 8,2 Mo |
| Glissé 2D / avec pentes, ombre et vent / 3D | 32 / 26 / 25 images/s | 28 / 21 / 22 images/s |

Léger recul, dans la marge pour la première visite ; la seconde visite (+0,5 s) et la fluidité avec couches (−5 images/s) sont à surveiller après la beta (piste : ce que le code de démarrage a gagné depuis le 0.8).

## Écartés (faux positifs)

Noms propres et textes des services officiels (bulletins, FFVL) restés en français ; changement de langue pendant une boîte de dialogue ou une partie de jeu (impossible : Paramètres n'est pas atteignable) ; « Calcul… » de l'eau sur réseau lent (jusqu'à 40 s, quatre serveurs Overpass, puis message et Réessayer) ; Horizon sur réseau lent (plus de 40 s de chargement, normal à 4 s par requête).

## Reste à faire

- B.1 : hors ligne sur une vraie zone téléchargée (build et `npm run preview`), reprise après une appli en arrière-plan, sauvegarde et import, navigateurs Safari iPhone et Firefox (à faire sur appareils).
- B.3 : relecture écran par écran avec un regard de débutant (états vides, retours après action).
- B.4 : petits liens dans les textes (« EAWS »), cases à cocher des lignes de Relief (19 px de haut), curseur d'heure (26 px) : les agrandir change l'apparence, à décider avec le propriétaire. Texte agrandi par le téléphone, lecteur d'écran réel.
- B.5 : série complète de captures, mesures, essai sur le terrain, PR vers `main` sur demande.
