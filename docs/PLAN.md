# PakDraw — plan complet de mise en œuvre (v2)

> **Objectif principal.** Une application mobile React Native qui inscrit un participant à une tombola en quelques secondes : la carte est détectée et lue automatiquement, les doublons sont signalés immédiatement, et toute la chaîne — de l'inscription à la remise des lots — reste hors ligne et sécurisée.

## 1. Objectif et décisions

PakDraw permet d'inscrire des participants à une tombola, de détecter les doubles inscriptions, puis de tirer et remettre les lots. L'événement fonctionne entièrement sur des appareils locaux, sans Internet, du premier démarrage jusqu'à la remise des lots. Les données d'identité ne quittent jamais les appareils autorisés, et seule une forme pseudonymisée en est conservée.

| Sujet | Décision |
|---|---|
| Priorité produit | **Vitesse d'inscription et sécurité sur mobile.** Tout ce qui ne sert pas le parcours terrain passe après V1 |
| Application terrain | React Native (New Architecture) en JavaScript/JSX sur Android. Caméra, détection et OCR en **module natif Kotlin** ; aucune image ne transite par le pont JS |
| Administration | **Android d'abord** (téléphone ou tablette admin). Windows est reporté après V1 et ne sera qualifié qu'en cas de besoin confirmé. Le domaine JavaScript reste partageable |
| Langues | Anglais et ourdou. Interface ourdoue en RTL, numéros affichés en LTR |
| Échelle | 500 à 2 000 participants pour la recette terrain, 1 à 10 postes agents. L'administrateur peut aussi inscrire en tant que A01 |
| Cartes | CNIC, Smart CNIC, NICOP, Smart NICOP et POC. Les générations papier/Teslin, à puce et à QR sont évaluées séparément |
| Parcours de scan | **Recto obligatoire, verso conditionnel** : le verso n'est demandé que pour les cartes à MRZ, en cas de doute sur le recto, ou si l'événement exige les villes |
| Premier pilote | Android physique d'entrée de gamme et de milieu de gamme, CNIC et NICOP, rectos entièrement en ourdou et bilingues, données fictives |
| Transferts | Wi-Fi local isolé avec synchronisation continue ; fichiers chiffrés en secours |
| Affichage public | Numéro de ticket seul par défaut. Nom complet, « Épouse de » ou « Fille de » uniquement sur choix explicite. Même règle pour le Live et l'export |
| PWA | Référence fonctionnelle et démonstration uniquement. Le scanner terrain est natif |

### Objectifs chiffrés (à vérifier sur les téléphones du pilote)

| Mesure | Cible |
|---|---|
| Détection de la carte dans le flux d'analyse | < 30 ms par image, 8 à 10 images/s |
| Capture automatique après stabilisation | ~1 s (≤ 2 s) |
| Champs proposés après la capture (recto) | < 1,5 s en milieu de gamme, < 3 s en entrée de gamme |
| Alerte de doublon après la lecture du numéro | < 200 ms en local |
| Inscription complète (médiane) | **≤ 15 s par participant** |
| Débit par poste | ≥ 180 inscriptions/heure en conditions réelles |
| Taux de correction manuelle du numéro d'identité | < 5 % sur un spécimen net |
| Mémoire pendant 2 min de scan continu | stable, sans fuite |

## 2. Situation actuelle

- **PWA de référence.** Événements multiples, inscriptions et déduplication, lots de transfert chiffrés, clôture, tirage, remise et Live. Les tests partagés couvrent les règles métier et le parseur.
- **Pilote Android React Native.** APK autonome compilé. Sur un seul appareil, il gère la création d'événements, l'inscription par A01, les lots, la clôture, le tirage, la remise et le Live. Le stockage local est chiffré en AES-GCM et protégé par l'Android Keystore. Les modèles OCR latin (Google ML Kit, modèle embarqué) et ourdou (Tesseract) sont inclus dans l'APK. Le build autonome a été vérifié sans permission Internet.
- **Scanner Android.** Caméra CameraX avec gabarit visuel et aperçu figé après la capture. Il essaie plusieurs rotations et redresse l'image avec OpenCV lorsque les quatre coins sont trouvés. ML Kit utilise la position des textes pour relire le numéro et la date situés sous leurs libellés. Les champs proposés restent modifiables.
- **Résultats confirmés.** Les tests instrumentés ont redressé des formes fictives en portrait et en diagonale, et rejeté une image vide. La caméra émulée a produit du texte OCR et rempli le formulaire, mais à partir de l'image d'origine : le redressement automatique sur ce flux caméra reste à valider.
- **Corpus public.** Sept présentations NADRA ont été découpées en quatorze faces pour les essais locaux : CNIC Teslin, Smart CNIC, CNIC à QR, Smart NICOP, NICOP à QR, Smart POC et POC à QR. Sur ces images publicitaires, petites et annotées, Tesseract extrait mal le texte. Sur le recto Teslin, le modèle ourdou a trouvé du texte ourdou mais ni le numéro au format attendu, ni les libellés du nom et de la date de naissance. Disposer d'une image publique ne suffit donc pas à qualifier une famille de cartes.
- **Reste à livrer.** Capture automatique, chemin rapide piloté par le numéro, capture guidée du verso, fusion de plusieurs prises, lecture complète de la MRZ, qualification POC/QR, alerte de doublon instantanée, rôles authentifiés, synchronisation LAN, export natif, pilotes physiques et recette de production.

[Guide Android et tests](mobile/README.md) · [Critères T01 à T26](ROADMAP.md) · [Source NADRA sur les cartes](https://www.nadra.gov.pk/identityDocument)

## 3. Architecture cible du scanner

```
CameraX ── flux d'analyse (≈640 px, YUV) ──► Détecteur natif (Kotlin, exécuteur dédié)
   │                                           ├─ quadrilatère + score qualité ──► RN : overlay (≤ 10 évts/s)
   │                                           └─ OCR rapide du numéro (ML Kit, ROI) ──► stabilité du numéro
   │
   └─ capture pleine résolution (déclenchée auto) ──► redressement ──► OCR par zones ──► parseurs
                                                                         ──► RN : champs + confiances
```

- **Tout le traitement d'image reste natif.** React Native ne reçoit que les coins, l'état, l'indice de qualité et les champs extraits. Pas de base64, pas de frames transmises au JS.
- **Contre-pression stricte** (`STRATEGY_KEEP_ONLY_LATEST`) : chaque image est libérée dès son analyse, et les `Mat` OpenCV sont libérés dans un bloc `finally`.
- **Modèles préchargés** au lancement de l'écran Événement (et non à l'ouverture du scanner) : ML Kit latin embarqué, OpenCV, et Tesseract `urd` chargé à la demande, en arrière-plan.
- **Aucune dépendance aux Google Play Services téléchargeables.** On utilise uniquement le modèle ML Kit *bundled*, et pas le Document Scanner de ML Kit, qui télécharge ses modules et casserait l'exigence « hors ligne dès le premier lancement ».
- **Le numéro d'identité est l'ancre.** Toutes les cartes NADRA portent un numéro à 13 chiffres au format `#####-#######-#`. On le cherche **dès le flux d'analyse**, sur l'image non redressée. S'il est lu de façon identique sur plusieurs images consécutives, la capture se déclenche même si le contour de la carte n'est pas parfait.

## 4. V0.2 — scanner Android rapide et fiable, sans réseau

### A. Corpus et mesure

1. Tenir une matrice par génération, famille, face, langue et condition de prise de vue. Classer chaque ligne : spécimen officiel exploitable, visuel annoté à faible résolution, document fictif, ou format sans spécimen disponible. Le NICOP Teslin ancien et le POC Teslin ancien restent des recherches à part.
2. Préparer les jeux de vérification locaux à partir des rectos et versos officiels disponibles. Générer à part des **scènes fictives** avec les coins annotés et des valeurs connues : portrait, paysage, diagonale, perspective, fond texturé, flou, reflet, recadrage partiel, faible luminosité, éclairage au néon. Réserver un lot de scènes indépendantes pour la recette.
3. Ajouter un **banc de mesure dans l'APK de debug**. Il rejoue le corpus sur l'appareil et exporte uniquement des métriques agrégées : coins corrects, lecture proposée par champ, correspondance exacte du numéro et de la date, confusion père/mari, statut MRZ, temps par étape (détection, capture, redressement, OCR, parsing) et taux de correction. Les images capturées et les valeurs OCR brutes restent hors du dépôt.

### B. Acquisition et géométrie

1. Conserver CameraX dans le module natif. Utiliser le flux d'analyse réduit pour la détection et la qualité, et réserver la capture pleine résolution (`ImageCapture`, latence minimale) à l'OCR. Gérer le focus continu, l'exposition centrée sur la carte et un bouton lampe.
2. Détecter un quadrilatère convexe aux proportions d'une carte ID-1 (1,586 ± 12 %), quelle que soit sa rotation. Redresser en mémoire sur une image normalisée (~1712 × 1080 px) et remettre le texte à l'endroit. OpenCV sert de référence mesurable.
3. **Repli rapide** si le contour échoue : utiliser le bloc de texte ML Kit qui contient le numéro, ainsi que les libellés, pour estimer l'orientation et la zone de la carte.
4. **Option à évaluer après mesure** : un petit détecteur de coins (TFLite, < 2 Mo, quantifié int8) entraîné sur les scènes fictives. Il n'est intégré que s'il bat OpenCV sur le corpus indépendant, en précision et en latence sur un appareil d'entrée de gamme.
5. **Capture automatique**, avec un bouton manuel toujours disponible. Échantillonner 8 à 10 images/s au maximum et mesurer le déplacement normalisé des coins, la netteté (variance du laplacien), les reflets et le remplissage. Après 4 ou 5 images stables, prendre 2 ou 3 captures pleine résolution, figer l'aperçu et confirmer par une vibration courte. En cas d'échec, afficher une consigne : s'approcher, stabiliser le téléphone, incliner la carte, ou reprendre la photo. Les seuils sont configurables et ajustés sur les téléphones du pilote.
6. **Condition de passage.** Le redressement doit être observé dans le parcours scanner de l'APK, d'abord avec une caméra émulée alimentée par une image, puis sur un téléphone physique. Vérifier le portrait, le paysage et la diagonale, le rejet d'une carte coupée, l'absence de faux contour sur un fond chargé, et le retour à la saisie manuelle. Les cibles de temps de la section 1 doivent être tenues.

### C. OCR recto-verso et rapprochement

1. **Recto.** OCR latin systématique (rapide). L'OCR ourdou ne tourne que si le recto ne contient pas de libellés anglais ou si un champ obligatoire manque. Choisir la disposition par famille à partir du texte et des ancres observées ; pour un modèle inconnu, se fier à la géométrie des libellés. Relire le numéro et la date sur des zones séparées et agrandies. Conserver les noms en Unicode et normaliser les chiffres arabes, ourdous et latins ainsi que les tirets.
2. **Verso conditionnel.** Il est demandé si la famille comporte une MRZ (NICOP, POC), si le recto reste incertain, ou si l'événement exige les villes. Le retournement est guidé et chaque face peut être reprise. Pour la MRZ : identifier les lignes, valider la structure et les sommes de contrôle. Les deux villes ne sont extraites que lorsque les valeurs sont nettes ; sinon, on propose la saisie manuelle avec une liste de villes hors ligne. Les lignes MRZ et les adresses complètes ne sont gardées que le temps de l'extraction.
3. **Fusion.** Comparer les résultats des 2 ou 3 captures. Un accord entre captures augmente la confiance ; un numéro ou une date en conflit est à revoir. Une MRZ valide peut confirmer les champs dont la signification est établie pour la famille, en distinguant numéro de document et numéro d'identité. Les confusions chiffre/lettre ne sont corrigées qu'aux positions documentées, et la correction reste visible si elle modifie une valeur proposée.
4. **Formats particuliers.** Le titre générique « National Identity Card » déclenche un choix manuel en cas d'ambiguïté. Le champ voisin suit le libellé de la carte : père ou mari. Une carte entièrement en ourdou suit le même parcours de confirmation. POC passe en revue manuelle tant que la structure de son identifiant et ses règles de déduplication ne sont pas établies. La compatibilité des QR physiques est vérifiée séparément des justificatifs numériques PakID ; un QR inconnu ne remplit aucun champ. **L'OCR et les contrôles de format n'authentifient pas une carte.**
5. **Condition de passage.** Sur un Android physique en mode avion dès le premier lancement, scanner et inscrire des spécimens fictifs de CNIC et NICOP, en version entièrement ourdoue et bilingue. Vérifier la lisibilité des champs, la distinction père/mari, les deux villes, le calcul exact de la majorité, les identifiants avec et sans tirets, et le blocage quand un champ essentiel est incertain. Mesurer le temps d'OCR par face et observer la mémoire pendant deux minutes de scan continu.

## 5. V0.3 — parcours d'inscription express et sécurité locale

### A. Parcours en un minimum de gestes

1. **Scan → alerte de doublon → confirmation → ticket.** Dès que le numéro est stable, l'application calcule sa référence HMAC et la cherche dans l'index local (SQLite indexé). Un doublon s'affiche **avant** le formulaire, avec le ticket et le poste d'origine, sans donnée personnelle.
2. **Confirmation sans clavier** : un écran récapitulatif avec les champs surlignés selon leur niveau de confiance. On ne touche qu'aux champs incertains ; tout le reste se valide d'un seul geste.
3. **Mode file d'attente.** Après validation, le scanner se rouvre immédiatement pour le participant suivant (caméra déjà chaude). Le numéro de ticket est affiché en grand ; l'impression sur imprimante thermique Bluetooth est une option à qualifier.
4. **Règles d'éligibilité instantanées** : majorité exacte, carte expirée (selon la règle de l'événement), plafond par personne. Chaque refus est motivé et journalisé, sans donnée en clair.
5. **Saisie manuelle de secours**, toujours accessible en un geste, avec clavier numérique et masque `#####-#######-#`.

### B. Sécurité de l'appareil

1. Clés par événement dans l'Android Keystore (matériel/StrongBox si disponible). La base est chiffrée, et la référence HMAC est calculée avec une clé par événement qui ne sort jamais du Keystore.
2. Aucune permission `INTERNET` dans le build terrain, `allowBackup=false`, règles d'extraction de données vides, `FLAG_SECURE` sur le scanner et les écrans d'identité, pas de captures d'écran ni d'aperçu dans les tâches récentes.
3. Images et texte OCR brut : **en mémoire uniquement**, tampons écrasés après extraction, aucun fichier temporaire. Le contrôle est fait sur le build distribué, y compris après un arrêt forcé de l'application.
4. Journaux expurgés : aucun numéro, nom, date complète ni adresse, avec un test automatique qui recherche ces motifs dans les logs et les exports.
5. Verrouillage du poste : PIN agent, verrouillage automatique après inactivité, et effacement de l'écran en cours quand l'application passe en arrière-plan.

### C. Condition de passage

Inscrire 200 participants fictifs à la suite sur un seul poste en mesurant la médiane et le 95ᵉ centile du temps d'inscription, le taux de corrections et la détection de doublons, y compris pour un même numéro saisi avec et sans tirets. Prouver qu'aucune donnée en clair n'apparaît dans la base, les journaux, le stockage ou une sauvegarde.

## 6. V0.4 — multi-postes, tirage et écran public

1. **Événements et rôles.** Authentification locale pour l'administrateur, l'agent et le superviseur. Un seul poste fait autorité par événement. L'administration peut aussi inscrire en tant que A01. L'historique est conservé quand on change d'événement. Les corrections, invalidations et exceptions sont réservées aux rôles autorisés, avec un motif journalisé.
2. **Appairage.** Autoriser individuellement jusqu'à dix postes, par QR affiché sur le poste admin et contenant une clé éphémère et une empreinte. Attribuer et révoquer les identités d'appareil. L'échange de clés passe par un canal authentifié.
3. **Synchronisation continue sur le Wi-Fi local.** Chaque inscription est une opération signée, avec séquence et identifiant, poussée au poste admin dès qu'elle est validée. Le poste admin rediffuse l'index des références HMAC, si bien que **les doublons entre postes sont détectés en quelques secondes**. Après une coupure, la synchronisation reprend au dernier accusé. Le Wi-Fi et les fichiers de secours utilisent le même mécanisme d'import validé.
4. **Fusion et clôture.** Avant toute écriture transactionnelle, on vérifie l'événement, l'émetteur, la signature, l'intégrité et la séquence. Les lots altérés, non autorisés ou tardifs sont rejetés, et un rejeu n'a aucun effet. Un numéro CNIC/NICOP canonique correspond à un seul participant. Les conflits, les séquences manquantes et les lots finaux absents sont signalés. Seul un superviseur habilité peut motiver une exception de clôture.
5. **Tirage.** Participants et règles sont verrouillés dans un instantané dont le **condensat est affiché publiquement avant le tirage**. Le tirage utilise la source aléatoire du système (`SecureRandom`), respecte le plafond par personne et le stock de chaque lot, et enregistre le résultat avant de l'afficher. Les annulations et remplacements sont motivés.
6. **Live.** L'écran grand format est servi en lecture seule par le poste admin sur le réseau local (navigateur d'une TV ou d'un PC) ou recopié en HDMI. Le Live et l'export public appliquent les préférences confirmées : aucun identifiant interne, suffixe, date de naissance ni donnée privée dans le flux public.
7. **Condition de passage.** Sur un routeur isolé : Android vers Android, coupure pendant la synchronisation, rejeu par fichier, révocation d'un poste, deux enregistrements divergents, agent absent, doublon inscrit simultanément sur deux postes. Mesurer la fusion de **2 000 inscriptions venant de dix postes**, puis livrer un APK signé.

## 7. V1 — validation terrain et sécurité

- **Données minimales.** Ne conserver que la référence pseudonymisée HMAC (clé par événement), l'année de naissance, le suffixe et les champs métier nécessaires. Le numéro complet, la date complète, les images de carte et les adresses complètes ne doivent apparaître ni dans la base, ni dans les exports, ni dans les journaux, les fichiers temporaires ou les sauvegardes.
- **Tirage vérifiable.** Contrôler la simultanéité, la reprise après arrêt, l'annulation motivée, la remise et le remplacement. Tester la cohérence du journal avec un témoin indépendant qui recalcule le condensat.
- **Continuité.** Tester la restauration d'une sauvegarde chiffrée, la perte d'un appareil, la rotation des clés si nécessaire et la suppression à la fin de la durée de conservation. Documenter les responsabilités de l'opérateur et la gestion des incidents.
- **Durcissement.** Obfuscation R8, vérification de signature de l'APK au démarrage, avertissement sur appareil rooté, audit des dépendances natives.
- **Exploitabilité.** Organiser une répétition générale avec cartes fictives, appareils variés (dont l'entrée de gamme), lumière extérieure et intérieure, et réseau sans Internet. Fournir un manuel agent/admin bilingue, une procédure de panne, les transcriptions de tests et des APK signés. Rejouer T01 à T26, plus les ajouts : RTL, mise à niveau, confidentialité du Live, capture du verso, reprise après coupure et objectifs de temps.
- **Autorisation réelle.** Valider le cadre juridique et les règles de l'événement : majorité, délai de réclamation, remises, annulations, information des participants, conservation et purge. Terminer l'audit de sécurité et la validation matérielle avant le premier événement avec des données réelles.

## 8. Après V1

- Console d'administration Windows, si un besoin terrain est confirmé (le domaine JavaScript et les formats sont déjà partagés).
- iOS, si la flotte d'appareils l'exige ; le module natif est alors à porter avec AVFoundation et Vision.
- Lecture du QR des nouvelles cartes, uniquement si NADRA publie un format ou un SDK exploitable hors ligne.

## 9. Ordre du prochain incrément

1. Ajouter le banc de mesure dans l'APK de debug et l'exécuter sur les quatorze faces NADRA et les scènes fictives. Agréger les résultats par génération, en séparant géométrie, OCR et extraction.
2. Implémenter dans le flux d'analyse la recherche du numéro (regex + stabilité sur plusieurs images) et la capture automatique, puis mesurer le temps jusqu'à la capture.
3. Couvrir les cas qui progressent vite : recto anglais à deux colonnes, recto ourdou, texte ambigu, orientation portrait, faux contours.
4. Rejouer le test par caméra émulée avec un spécimen officiel autorisé, puis sur un téléphone Android d'entrée de gamme en mode avion. Vérifier que le quadrilatère retenu est bien la carte et non un objet du fond.
5. Livrer l'alerte de doublon instantanée et l'écran de confirmation sans clavier, puis mesurer le temps d'inscription médian sur 200 participants fictifs.
6. Livrer ensuite le verso conditionnel et la fusion, puis les rôles et la synchronisation entre appareils.

## Références

- [Cahier des charges](SPECIFICATION.md) · [Modèle de données](DATA_MODEL.md) · [Critères de recette](ROADMAP.md)
- [CNIC NADRA](https://www.nadra.gov.pk/identityDocument/cnic?tab=nic) · [NICOP NADRA](https://www.nadra.gov.pk/identityDocument/nicop) · [POC NADRA](https://www.nadra.gov.pk/identityDocument/poc?action=new)
- [ML Kit embarqué Android](https://developers.google.com/ml-kit/vision/text-recognition/v2/android) · [Tesseract Urdu](https://github.com/tesseract-ocr/tessdoc/blob/main/Data-Files.md)
