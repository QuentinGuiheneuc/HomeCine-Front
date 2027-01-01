# Tests à la main — Musique, sources, accessibilité

Cocher `[x]` une fois vérifié. Un test coché ne doit plus casser : le refaire
avant chaque commit qui touche à sa partie.

**Voir ce qui part au serveur :** F12 → onglet Réseau, filtrer sur `play`.
Aucun test ne doit montrer `PUT /spotify/devices/play`.

---

## Spotify

- [X] **Titres likés, ▶ d'une ligne** : ce titre part sur le lecteur choisi, pas dans une autre pièce.
  Réseau : `POST /library/play` avec `source: "spotify"`, `type: "track"` et une seule `uri`.
- [X] **Titres likés, bouton « Lire »** : toute la collection part, depuis le début.
  Réseau : `POST /library/play` avec `type: "playlist"`, `id: "liked"`, sans `uri`.
- [ ] **Titres likés, bouton « Lire en aléatoire »** (corrigé) : la collection part et l'aléatoire s'allume sur le lecteur (icône aléatoire allumée dans le lecteur du bas).
- [X] **Titres likés, sans rien en lecture côté Spotify** : pas d'erreur 404, la musique part quand même.
- [X] **Playlist Spotify ordinaire** : le ▶ d'une ligne lance le titre, « Lire » lance la playlist.
- [ ] **Playlist, bouton « Lire en aléatoire »** (corrigé) : la playlist part et l'aléatoire s'allume. Pareil pour un album.
- [X] **▶ du lecteur du bas sur un lecteur Spotify à l'arrêt** : « Chargement » s'affiche, puis la lecture démarre.
- [X] **Pas de bouton ⤓ Télécharger** sur les titres Spotify.
- [X] **Pas de bouton « Copier ses titres dans une playlist maison »** sur une playlist Spotify.
- [X] *Limite connue* : le ▶ d'une ligne des Titres likés ne continue pas sur les suivants (il faut que le serveur accepte un titre de départ).

## YouTube

- [X] **Titres likés, ▶ d'une ligne** : le titre part. **« Lire »** : toute la liste part. (Inchangé.)
- [ ] **Bouton ⤓ Télécharger** sur un titre YouTube → « Téléchargement lancé », à chacun de ces endroits :
  - [X] accueil, résultats de recherche (Titres)
  - [ ] une playlist
  - [ ] un album
  - [X] un artiste
  - [X] Titres aimés
  - [X] une playlist maison un par un
  - [ ] Tous les titres
  - [X] le lecteur du bas
  - [X] la file d'attente
- [X] **Bouton « Copier ses titres dans une playlist maison »** présent sur une playlist YouTube.
- [ ] **Accueil, carte d'import d'une playlist par URL** : YouTube est proposé par défaut.
- [X] **File d'attente** : Monter, Descendre et Retirer marchent.

## SoundCloud, Tidal, Deezer 

j'ai pas de compte.

Pour chacune :

- [ ] **Titres likés** : le ▶ d'une ligne et « Lire » marchent. (Inchangé.)
- [ ] **File d'attente** : Monter, Descendre et Retirer marchent.
- [ ] **Panneau Lecteurs** : le bouton « Réinitialiser » est là (nouveau pour SoundCloud et Tidal), et il vide la file.
- [ ] **Panneau Lecteurs** : l'icône est celle de la source, pas une note de musique.
- [ ] **Pas de bouton ⤓ Télécharger.**

## Fichiers (FilePlayer)

- [X] **Accueil** : la section Dossiers apparaît quand la source Fichiers est cochée, et disparaît quand elle est décochée.
- [X] **Tous les titres** : la baguette « Enrichir » est sur les fichiers seulement ; « Enrichir tout » ne prend que les fichiers.
- [ ] **Grosse liste** (Tous les titres, un gros dossier) : elle se charge par grandes pages, sans des dizaines d'allers-retours. il prand les fichier affichier.
- [X] **File d'attente** : Monter, Descendre et Retirer marchent ; « Réinitialiser » est dans le panneau Lecteurs.

## Lecteur affiché (aucun lecteur choisi)

- [ ] **Un lecteur en pause, un autre qui joue** (ex. fichiers en pause, YouTube en lecture) : la barre du bas et le mini-lecteur montrent celui qui joue ; pause et volume agissent sur lui.
- [ ] **Deux lecteurs qui jouent** : la barre garde celui qu'elle montrait, et la file d'attente montre le même.
- [ ] **Pause sur le lecteur affiché**, un autre en pause à côté (ex. YoutubeSalon affiché, filMuti en pause) : la barre ne bouge pas, et ▶ relance le même. Pareil avec Spotify.
- [ ] **Plus rien ne joue et le lecteur affiché s'éteint** : la barre passe sur celui en pause.
- [ ] **Un lecteur choisi** (panneau Lecteurs) : il reste affiché, même à l'arrêt.

## Écoute du flux Snap (/eq/view et VU-mètres de /eq)

- [ ] **FIFO en 16 bits** : les VU-mètres et les vues suivent la musique, comme avant.
- [ ] **FIFO passés en 24 bits** (puis 32) : mêmes niveaux qu'en 16 pour le même morceau, pas de barres pleines ni de bruit.

## Flux Snapcast (Serveurs Snap, compte admin, serveur à jour)

- [ ] **Sans compte admin** (ex. droit « système » seul) : pas de ligne « Flux ajoutés ».
- [ ] **Ajouter un flux tcp** : le bouton attend 2 à 6 s, puis le flux apparaît dans « Flux ajoutés ». Le son se coupe quelques secondes partout.
- [ ] **Ajouter un tube** : il apparaît dans les FIFO du serveur.
- [ ] **Nom déjà pris ou source refusée** : le message du serveur s'affiche tel quel.
- [ ] **Retirer un flux** (croix) : confirmation qui prévient de la coupure, puis il disparaît.

## Redémarrage du serveur (Paramètres → Mise à jour)

- [ ] **Compte admin** : « Redémarrage rapide » et « Redémarrage complet (machine) » à côté de « Service démarré depuis ». Sans compte admin (ex. droit « maj » seul) : pas de boutons.
- [ ] **Confirmation** : elle nomme le serveur du menu et prévient que le son se coupe dans toutes les salles.
- [ ] **Redémarrage rapide** : « Redémarrage… », puis « … a redémarré » en moins d'une minute, sans reconnexion.
- [ ] **Redémarrage complet** : pareil, en quelques minutes. Sans `sudo bash install_service.sh` sur le serveur : le message du serveur s'affiche, rien ne s'arrête.
- [ ] **Après une mise à jour du dépôt du serveur** : badge « redémarrage nécessaire » sur sa carte, avec « Redémarrage rapide » (ou « demander à un admin »). Il disparaît après le redémarrage.

## Icônes

- [ ] **Barre latérale Musique** : chaque bouton de source a sa bonne icône.
- [ ] **Panneau Lecteurs** : l'entrée audio (controlInput) a l'icône de prise RCA.
- [ ] **Lecteur du bas** : l'icône du lecteur actif est la bonne.

---

## Accessibilité

### Sans lecteur d'écran

- [X] **Onglet du navigateur** : chaque page a son titre (« Musique · HomeCine », « Égaliseur · HomeCine »…).
- [X] **Clavier, Musique** : Tab passe sur les cartes et les lignes ; Entrée ou Espace les ouvre.
- [X] **Double-clic** : il marche toujours sur les cartes et les lignes.
- [X] **Boutons révélés au survol** (▶ d'une ligne, ⤓) : ils apparaissent aussi quand on arrive dessus avec Tab.
- [X] **Échap** : referme la bibliothèque sur mobile ; sinon, revient à l'accueil de Musique.

### Avec un lecteur d'écran (NVDA, gratuit sous Windows)

- [ ] **Lecteur du bas** : les boutons annoncent « Lecture » ou « Pause », « Boucle : titre », « Couper le son »…
- [ ] **Position** : annoncée « 1:23 sur 3:40 » ; **volume** : « 40 % ».
- [ ] **Égaliseur** : un curseur annonce « Cellule 1 : gain, 0.0 dB ».
- [ ] **Réglages** : les interrupteurs et les listes annoncent leur nom (pas seulement « interrupteur »).

---

## À savoir pendant les tests

- Page d'un appareil, ajout d'un client Snap : l'interrupteur affiché « Auto start » règle le redémarrage auto, et « Auto restart » le démarrage auto. La liste « Canaux » choisit en fait le lecteur audio.
