# Liaison ArkiFamily → Lenexus

Cette liaison ne migre aucune base. La consultation générale reste en lecture
seule. Seule l’ouverture du calendrier de l’Avent peut réserver un cadeau, dans
le registre Arki partagé avec Discord ; sa livraison est effectuée par le bot.
Aucun paiement, commande, ticket ou salon Discord n’est créé par cette liaison.
Lenexus reste responsable des tribus. Les sessions et tokens Discord restent séparés.

## Avant activation

1. Examiner et fusionner les branches des **deux** dépôts séparément.
2. Déployer uniquement après vérification des configurations de chaque service.
3. Choisir une même clé aléatoire forte d'au moins 32 caractères, réservée à cette
   liaison. La créer/conserver avec les outils Secrets ; jamais dans Git, un message,
   une URL ou une variable `VITE_`.
4. Dans le service ArkiFamily réellement appelé (Railway ou Dashboard publié),
   définir `NEXUS_BRIDGE_TOKEN` et `NEXUS_BRIDGE_ENABLED=true`. Le service doit
   disposer de sa connexion PostgreSQL et de son propre `DISCORD_TOKEN`.
5. Dans le **backend** Lenexus, définir `ARKI_BRIDGE_TOKEN` avec la même clé,
   et `ARKI_BRIDGE_URL` avec l'origine HTTPS publiée d'ArkiFamily, sans chemin
   (pas une URL de preview, pas une URL de base PostgreSQL).
6. Configurer le même serveur Discord : `settings.guild.guildId` dans ArkiFamily
   et `DISCORD_GUILD_ID` dans Lenexus. Le bot ArkiFamily doit pouvoir vérifier les
   membres et rôles de ce serveur.

Les Secrets Replit ne sont pas automatiquement transmis au processus Railway.
Ne pas réutiliser un token Discord comme clé de liaison.

Sans configuration, les écrans affichent une erreur explicite ; les anciens
écrans Lenexus et les bots continuent de fonctionner. Mettre
`NEXUS_BRIDGE_ENABLED=false` coupe la liaison sans supprimer de données.

## Contrat versionné

Requêtes GET vers `/api/nexus/v1/account`, `/catalog`, `/staff?page=1`
et `/map-status`. Les routes de compte exigent `Authorization: Bearer …`,
`X-Arki-Actor-Id` et `X-Arki-Guild-Id`. Le backend Lenexus déduit l'acteur de sa
session Discord et la source vérifie sa présence sur le serveur.

`GET /api/nexus/v1/map-status` est accessible sans identité Discord : la
clé de liaison reste obligatoire. La réponse contient `schemaVersion`, `checkedAt`
et les 12 slugs publics approuvés avec leur état normalisé, sans identifiant GPanel
ni détail de ressource. Une erreur de ressource pour une carte devient `unknown`;
une panne générale de GPanel renvoie `503`. Le résultat est mis en cache 20 secondes
et cette route est limitée à 600 demandes par minute et par adresse IP. Les réponses
restent `no-store`.

### Calendrier de l’Avent partagé

- `GET /api/nexus/v1/advent/public` et `/advent/image` : état public et illustration
  approuvée du jour, pour l’accueil. Clé serveur et serveur Discord configuré
  obligatoires, mais aucune session joueur requise.
- `GET /api/nexus/v1/advent/me` : même calendrier et uniquement les ouvertures du
  joueur dont l’identité est vérifiée. Aucun cadeau futur n’est dévoilé.
- `POST /api/nexus/v1/advent/open` : seule écriture autorisée. Corps `{year,day}`.
  L’identité vient des en-têtes serveur authentifiés et de la vérification de
  présence sur Discord, jamais du corps ou de paramètres choisis par le navigateur.
  Le backend du Nexus exige en plus sa session Discord et son jeton CSRF.
- Les deux supports réutilisent la même clé unique année/jour/serveur/joueur,
  le même verrou PostgreSQL et le même cadeau déjà tiré. Aucun quota local ou
  synchronisation a posteriori. Un double clic simultané peut recevoir `409` :
  relire l’état avant de réessayer, sans créer un second cadeau.
- Une ouverture site réserve le cadeau en `pending`. Le bot reprend les
  livraisons toutes les 30 secondes environ, sans doublons d’inventaire ; un bot
  arrêté laisse la livraison en attente, il ne fait pas croire à une livraison.
  Les rôles de la veille ne sont jamais attribués après expiration.
- Le jour et l’éligibilité sont calculés côté serveur, heure de Paris.
  Les jours passés restent perdus et une page restée ouverte ne peut pas
  consommer accidentellement la case du lendemain.
- Une case avec tombola fournit `reward.ticket` : numéro, identifiant de
  tombola, nom du lot, date du tirage et objet-ticket d’inventaire. Les numéros
  commencent à 1 pour chaque tombola (jour et lot), pas pour chaque joueur.
  Le numéro et l’inscription sont enregistrés dans la même transaction que
  l’ouverture. Site et Discord ne peuvent pas créer deux tickets pour une case.
- Le tirage est automatique le lendemain à **9 h Europe/Paris**, y compris
  le 25 décembre pour les tickets du 24. Il reprend après une interruption du
  bot sans changer un gagnant déjà enregistré. Un gagnant reste éligible aux
  tombolas suivantes. Le lot est un contenu d’inventaire configuré par le staff,
  pas un simple libellé ; objets, packs développés et objets libres sont crédités
  une seule fois, comme les cadeaux ordinaires.
- L’état personnel peut compléter `reward.ticket.result` avec le numéro et le
  nom du gagnant, `isWinner` et l’état réel de livraison. Les listes de
  participants et les lots des futures cases ne sont pas exposés publiquement.
  Le bot annonce le résultat dans le salon de publication ; un envoi Discord
  incertain est vérifié dans l’historique plutôt que renvoyé à l’aveugle.
- Le Dashboard permet de configurer le lot et de suivre les numéros gagnants,
  les livraisons et les erreurs. La simulation ne crée aucun ticket réel ni gain.

## Intégration dans le vrai projet Nexus

La copie `.local/lenexus-bridge` n’est pas le site public et est exclue de Git.
Les modifications du site et de son API sont conservées dans
`nexus-bridge/lenexus-advent.patch`, sans secrets ni données de joueurs.
Régénération depuis la copie de travail : `node scripts/export-lenexus-advent.js`.
Le script exporte le patch et effectue seulement une vérification à blanc, sans
modifier le projet séparé ou déployer un service.

Appliquer ce patch après revue dans le workspace JavaScript **du vrai site**
(racine contenant `artifacts/`), sur une branche dédiée et sans remplacer ses
autres fichiers. Vérifier d’abord `git apply --check /chemin/lenexus-advent.patch`.
Si les points d’insertion ont changé, intégrer les deux imports/montages
manuellement plutôt que remplacer les pages ou les routes existantes.
Le patch ajoute les fichiers de calendrier et ses tests ; les seuls changements
de fichiers existants concernent le montage du routeur, le composant d’accueil
et l’inclusion des tests.

Si le vrai Nexus possède déjà une version du calendrier, ne pas réappliquer le
patch complet comme une nouvelle installation. Utiliser les fichiers du patch
comme référence pour intégrer la prise en charge des tickets et résultats dans
son code actuel, en conservant ses personnalisations visuelles et de session.

Vérifier avec Node.js >=22.16 :
`pnpm --filter @workspace/api-server test`,
`pnpm --filter @workspace/api-server build`,
`pnpm --filter @workspace/arki-tribes typecheck` et le build Vite avec
`PORT` et `BASE_PATH` configurés comme dans son environnement.
Le contrôle de type API global a encore des erreurs antérieures hors calendrier :
ne pas les cacher ni les traiter comme des erreurs introduites par cette liaison.

Mettre à jour le service Arki et le site/API Nexus séparément, uniquement après
accord de publication. Ne pas publier cette copie comme nouveau site de remplacement.
Le compte Discord utilisé sur le site doit être celui du joueur sur le serveur.

- Compte : uniquement son inventaire, ses 50 dernières commandes, ses tickets
  shop/spawn/reclaim et 30 mouvements d'inventaire. Pas de notes staff ni de
  transcriptions.
- Catalogue : prix de base, variantes/options disponibles. Les promotions et
  réductions finales restent calculées par le parcours ticket existant.
- Staff : 50 commandes par page. Il faut être autorisé sur Lenexus **et** être
  propriétaire/administrateur Discord ou posséder un rôle shop configuré dans
  ArkiFamily. Un droit sur un seul site ne suffit pas.

Un lien vers un ancien ticket fermé peut ne plus fonctionner si son salon a été
supprimé. `paid` signifie encaissé, pas une nouvelle preuve de livraison.

## Contrôles avant mise en ligne

- Joueur A : ne voit jamais les données du joueur B, même avec un ID dans l'URL.
- Visiteur anonyme : consultation du calendrier public autorisée ; compte,
  ouvertures personnelles et ouverture du jour refusés sans session Discord.
- Staff sans autorisation ArkiFamily : refusé.
- Clé absente/invalide, serveur différent, Discord ou PostgreSQL indisponibles :
  erreur explicite, aucun repli local ou écriture.
- Vérifier les écrans avec des comptes réellement connectés après configuration.

Tests ArkiFamily : `node --test tests/nexus-bridge.test.js`.
