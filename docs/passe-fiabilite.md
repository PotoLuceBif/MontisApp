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

## Écartés (faux positifs)

Noms propres et textes des services officiels (bulletins, FFVL) restés en français ; changement de langue pendant une boîte de dialogue ou une partie de jeu (impossible : Paramètres n'est pas atteignable) ; « Calcul… » de l'eau sur réseau lent (jusqu'à 40 s, quatre serveurs Overpass, puis message et Réessayer) ; Horizon sur réseau lent (plus de 40 s de chargement, normal à 4 s par requête).

## Reste à faire

- B.1 : hors ligne sur une vraie zone téléchargée (build et `npm run preview`), reprise après une appli en arrière-plan, sauvegarde et import, navigateurs Safari iPhone et Firefox (à faire sur appareils).
- B.3 : relecture écran par écran avec un regard de débutant (états vides, retours après action).
- B.4 : petits liens dans les textes (« EAWS »), cases à cocher des lignes de Relief (19 px de haut), curseur d'heure (26 px) : les agrandir change l'apparence, à décider avec le propriétaire. Texte agrandi par le téléphone, lecteur d'écran réel.
- B.5 : série complète de captures, mesures, essai sur le terrain, PR vers `main` sur demande.
