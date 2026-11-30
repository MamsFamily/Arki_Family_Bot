const commands = [
  {
    name: 'avent-test',
    description: 'Teste en privé une case de l’Avent, sans distribuer de cadeau (Admin)',
    dm_permission: false,
    // Runtime checks include Arki's admin role, which need not have Discord's
    // Administrator permission. Do not hide this command behind that bit alone.
    options: [
      { name: 'jour', type: 4, description: 'Journée de décembre à simuler', required: true, min_value: 1, max_value: 24 },
    ],
  },
  {
    name: 'bouton-role',
    description: 'Publie un message avec un bouton pour prendre ou retirer un rôle',
    dm_permission: false,
    options: [
      { name: 'message', type: 3, description: 'Texte du message (utilise \\n pour un saut de ligne)', required: true, min_length: 1, max_length: 2000 },
      { name: 'role', type: 8, description: 'Rôle ajouté ou retiré au clic', required: true },
      { name: 'bouton', type: 3, description: 'Texte du bouton', required: false, min_length: 1, max_length: 80 },
      {
        name: 'couleur', type: 3, description: 'Couleur du bouton', required: false,
        choices: ['bleu', 'vert', 'rouge', 'gris'].map(value => ({ name: value, value })),
      },
      { name: 'emoji', type: 3, description: 'Emoji du bouton (Unicode ou emoji Discord)', required: false, max_length: 100 },
      { name: 'salon', type: 7, description: 'Salon de publication (par défaut : salon actuel)', required: false, channel_types: [0, 5] },
    ],
  },
  {
    name: 'destroywilddinos',
    description: 'Supprime les dinos sauvages sur une carte Legion ou sur les 12 cartes (Admin)',
    options: [{
      name: 'carte',
      type: 3,
      description: 'Carte ARK ciblée (ou toutes les 12 cartes du cluster)',
      required: true,
      choices: [
        { name: 'Toutes les 12 cartes du cluster', value: 'all' },
        ...require('./web/legionManager').MAPS.map(map => ({ name: map.name, value: map.id })),
      ],
    }],
  },
  {
    name: 'roulette',
    description: 'Lance la roue de la chance Arki (Admin et Modo)',
  },
  {
    name: 'set-choices',
    description: 'Modifie le titre et les choix de la roulette (Admin et Modo)',
    options: [
      { name: 'title', type: 3, description: 'Le titre au centre (max 20 caractères)', required: true },
      { name: 'choices', type: 3, description: 'Les choix séparés par des virgules (ex: Choix1,Choix2,Choix3)', required: true },
    ],
  },
  {
    name: 'show-choices',
    description: 'Affiche les choix actuels de la roulette',
  },
  {
    name: 'votes',
    description: 'Affiche le classement des votes du mois dernier (Admin et Modo)',
  },
  {
    name: 'publish-votes',
    description: 'Publie les résultats des votes mensuels (Admin et Modo)',
    options: [
      {
        name: 'mois',
        type: 3,
        description: 'Forcer le nom du mois (ex: mai, MAI). Utile si lancé en fin de mois.',
        required: false,
      },
    ],
  },
  {
    name: 'test-votes',
    description: 'Prévisualise les résultats sans rien publier ni distribuer (Admin et Modo)',
  },
  {
    name: 'pay-votes',
    description: 'Distribue uniquement les diamants sans publier de message (Admin et Modo)',
    options: [
      {
        name: 'mois',
        type: 3,
        description: 'Forcer le nom du mois (ex: mai, MAI). Utile si lancé en fin de mois.',
        required: false,
      },
    ],
  },
  {
    name: 'distribution_recompenses',
    description: 'Publie la liste complète des votes avec récompenses distribuées (Admin et Modo)',
    options: [
      {
        name: 'mois',
        type: 3,
        description: 'Forcer le nom du mois (ex: mai, MAI). Utile si lancé en fin de mois.',
        required: false,
      },
    ],
  },
  {
    name: 'vote-rapport',
    description: 'Publie le rapport de distribution : qui a été payé, qui ne l\'a pas été (Admin et Modo)',
  },
  {
    name: 'annuler-votes-mois',
    description: 'Annule uniquement le dernier versement de votes, après aperçu (Admin)',
    options: [
      {
        name: 'mois',
        type: 3,
        description: 'Mois récompensé à filtrer (ex: octobre). Défaut : dernier versement tous mois confondus.',
        required: false,
      },
      {
        name: 'depuis',
        type: 3,
        description: 'Anciens versements sans lot : début exact avec fuseau (ex: 2026-11-06T10:15:00+01:00)',
        required: false,
      },
    ],
  },
  {
    name: 'dino-roulette',
    description: 'Lance la roulette Dino Shiny avec le top 10 des votants (Admin et Modo)',
  },
  {
    name: 'traduction',
    description: 'Traduit un message en français',
    options: [
      { name: 'message', type: 3, description: "Le lien ou l'identifiant du message à traduire", required: true },
    ],
  },
  {
    name: 'inventaire',
    description: "Affiche l'inventaire d'un joueur",
    options: [
      { name: 'joueur', type: 6, description: 'Le joueur dont vous voulez voir l\'inventaire (par défaut: vous-même)', required: false },
    ],
  },
  {
    name: 'inventaire-historique',
    description: "Affiche ton historique de transactions (visible uniquement par toi)",
    options: [],
  },
  {
    name: 'classement',
    description: '🏆 Affiche le classement des diamants du serveur',
  },
  {
    name: 'compte',
    description: 'Affiche le contenu de ton porte-monnaie (diamants et fraises)',
    options: [
      { name: 'membre', type: 6, description: 'Voir le compte d\'un autre joueur (optionnel)', required: false },
    ],
  },
  {
    name: 'shop',
    description: 'Parcourir et commander dans le shop Arki (éphémère)',
  },
  {
    name: 'attribuer-pack',
    description: 'Attribue les items d\'un pack spécial à un joueur (Admin et Modo)',
    options: [
      { name: 'joueur', type: 6, description: 'Le joueur qui reçoit le pack', required: true },
      { name: 'pack', type: 3, description: 'Le pack à attribuer', required: true, autocomplete: true },
    ],
  },
  {
    name: 'inventaire-admin',
    description: 'Gestion des inventaires (Admin et Modo)',
    options: [
      {
        name: 'reset',
        type: 1,
        description: "Réinitialiser l'inventaire d'un joueur",
        options: [
          { name: 'joueur', type: 6, description: "Le joueur dont l'inventaire sera réinitialisé", required: true },
        ],
      },
      {
        name: 'historique',
        type: 1,
        description: "Voir l'historique des transactions d'un joueur",
        options: [
          { name: 'joueur', type: 6, description: "Le joueur dont vous voulez voir l'historique", required: true },
        ],
      },
    ],
  },
  {
    name: 'inventaire-ajouter',
    description: 'Ajouter des items à un joueur (Admin et Modo)',
    options: [
      { name: 'joueur', type: 6, description: 'Le joueur', required: true },
      { name: 'item', type: 3, description: "L'item à ajouter (liste) ou ➕ Ajouter item occasionnel", required: true, autocomplete: true },
      { name: 'quantité', type: 4, description: 'La quantité à ajouter', required: true, min_value: 1 },
      { name: 'raison', type: 3, description: "Raison de l'ajout", required: false },
    ],
  },
  {
    name: 'inventaire-retirer',
    description: 'Retirer des items à un joueur (Admin et Modo)',
    options: [
      { name: 'joueur', type: 6, description: 'Le joueur', required: true },
      { name: 'item', type: 3, description: "L'item à retirer", required: true, autocomplete: true },
      { name: 'quantité', type: 4, description: 'La quantité à retirer', required: true, min_value: 1 },
      { name: 'raison', type: 3, description: 'Raison du retrait', required: false },
    ],
  },
  {
    name: 'inventaire-transferer',
    description: '🔒 Admin — Transfère l\'intégralité de l\'inventaire d\'un joueur vers un autre',
    options: [
      { name: 'source',      type: 6, description: 'Joueur dont on vide l\'inventaire', required: true },
      { name: 'destination', type: 6, description: 'Joueur qui reçoit les items',       required: true },
      { name: 'raison',      type: 3, description: 'Motif du transfert',                required: true },
    ],
  },
  {
    name: 'ticket-shop',
    description: 'Ouvre un ticket shop interactif pour passer une commande (dinos, packs...)',
  },
  {
    name: 'ticket-shop-panel',
    description: 'Publie l\'embed shop avec le bouton d\'ouverture de ticket dans le salon courant (Admin)',
  },
  {
    name: 'spawn-panel',
    description: 'Publie le panneau d\'admission Spawn Joueur dans le salon courant (Admin)',
  },
  {
    name: 'event-panel',
    description: 'Publie un panneau de ticket événement temporaire dans le salon courant (Admin)',
    options: [
      {
        name: 'nom',
        type: 3,
        description: 'Nom de l\'événement (affiché dans le panel et les tickets)',
        required: true,
      },
    ],
  },
  {
    name: 'loup-garou-roles',
    description: '🐺 Publie les rôles actifs du Loup-Garou et leurs descriptions',
  },
  {
    name: 'loup-garou-inscription',
    description: '🐺 Configure et publie le panneau de participation au Loup-Garou',
    default_member_permissions: '8',
    options: [
      { name: 'salon', type: 7, description: 'Salon public où publier le bouton', required: true },
      { name: 'role', type: 8, description: 'Rôle donné aux participants', required: true },
    ],
  },
  {
    name: 'creer-giveway',
    description: 'Crée et publie un giveaway dans le salon courant (Admin et Modo)',
    options: [
      { name: 'ping_everyone', type: 5, description: 'Mentionner @everyone pour annoncer le giveaway', required: false },
    ],
  },
  {
    name: 'giveway-participants',
    description: 'Affiche les participants du giveaway en cours (ou du dernier terminé)',
    options: [
      { name: 'id', type: 3, description: 'ID du giveaway (optionnel — auto-détecté si absent)', required: false },
    ],
  },
  {
    name: 'giveway-retirer',
    description: 'Retire un participant du giveaway en cours (Admin et Modo)',
    options: [
      { name: 'utilisateur', type: 6, description: 'Membre à retirer du giveaway', required: true },
      { name: 'id', type: 3, description: 'ID du giveaway (optionnel — auto-détecté si absent)', required: false },
    ],
  },
  {
    name: 'relancer-giveway',
    description: 'Relance le tirage au sort d\'un giveaway terminé (Admin et Modo)',
    options: [
      { name: 'id', type: 3, description: 'ID du giveaway', required: true },
    ],
  },
  {
    name: 'inventaire-distribuer-item',
    description: 'Distribue un item à plusieurs joueurs en même temps (Admin et Modo)',
    options: [
      { name: 'joueurs', type: 3, description: 'Mentionnez les joueurs : @joueur1 @joueur2 ...', required: true },
      { name: 'item', type: 3, description: "L'item à distribuer ou ➕ Item occasionnel", required: true, autocomplete: true },
      { name: 'quantité', type: 4, description: 'Quantité par joueur', required: true, min_value: 1 },
      { name: 'nom', type: 3, description: "Nom de l'item (uniquement pour ➕ Item occasionnel)", required: false },
      { name: 'raison', type: 3, description: 'Raison de la distribution', required: false },
    ],
  },
  {
    name: 'migrer-ub',
    description: '🔒 Admin — Importe les soldes UnbelievaBoat (cash + banque) → Diamants Arki',
    default_member_permissions: '8',
  },
  {
    name: 'niveau',
    description: '⭐ Affiche ton niveau XP et ta progression',
    options: [
      { name: 'membre', type: 6, description: 'Voir le niveau d\'un autre joueur (optionnel)', required: false },
    ],
  },
  {
    name: 'classement-xp',
    description: '🏅 Classement des joueurs par niveau XP',
  },
  {
    name: 'xp-donner',
    description: '🔒 Admin — Donne de l\'XP à un joueur',
    default_member_permissions: '8',
    options: [
      { name: 'joueur', type: 6, description: 'Joueur ciblé', required: true },
      { name: 'montant', type: 4, description: 'Quantité d\'XP à donner', required: true, min_value: 1 },
    ],
  },
  {
    name: 'xp-retirer',
    description: '🔒 Admin — Retire de l\'XP à un joueur',
    default_member_permissions: '8',
    options: [
      { name: 'joueur', type: 6, description: 'Joueur ciblé', required: true },
      { name: 'montant', type: 4, description: 'Quantité d\'XP à retirer', required: true, min_value: 1 },
    ],
  },
  {
    name: 'xp-forcer-niveau',
    description: '🔒 Admin — Force le niveau d\'un joueur SANS distribuer les récompenses (migration)',
    default_member_permissions: '8',
    options: [
      { name: 'joueur', type: 6, description: 'Joueur ciblé', required: true },
      { name: 'niveau', type: 4, description: 'Niveau cible (0 = réinitialiser)', required: true, min_value: 0 },
    ],
  },
  {
    name: 'travail',
    description: '💼 Travaille pour gagner entre 50 et 250 💎 (utilisable toutes les 4h)',
  },
  {
    name: 'revenus',
    description: '💰 Récupère tes revenus hebdomadaires selon tes rôles',
  },
  {
    name: 'envoyer',
    description: '🤝 Envoie des diamants à un autre joueur',
    options: [
      { name: 'joueur',  type: 6, description: 'Le joueur qui reçoit les diamants', required: true },
      { name: 'montant', type: 4, description: 'Nombre de diamants à envoyer', required: true, min_value: 1 },
      { name: 'raison',  type: 3, description: 'Raison du transfert (vente, don, service…)', required: true },
    ],
  },
  {
    name: 'amende',
    description: '🔒 Admin — Inflige une amende en diamants à un joueur',
    options: [
      { name: 'joueur', type: 6, description: 'Le joueur pénalisé', required: true },
      { name: 'montant', type: 4, description: 'Montant de l\'amende en diamants', required: true, min_value: 1 },
      { name: 'raison', type: 3, description: 'Motif de l\'amende', required: true },
      { name: 'photo', type: 11, description: 'Fichier justificatif (image, vidéo…)', required: false },
    ],
  },
  {
    name: 'revenus-debloquer',
    description: '🔒 Admin — Réinitialise le cooldown /revenus d\'un joueur (rôles nouveaux non détectés)',
    default_member_permissions: '8',
    options: [
      { name: 'joueur', type: 6, description: 'Le joueur à débloquer', required: true },
    ],
  },
  {
    name: 'aide',
    description: '📖 Liste toutes les commandes disponibles, par catégorie',
  },
  {
    name: 'aide-admin',
    description: '🔒 Admin — Liste toutes les commandes d\'administration, par catégorie',
    default_member_permissions: '8',
  },
  {
    name: 'casino',
    description: '🎰 Ouvre le menu du casino (Slots, Blackjack, Roulette, Roulette Russe, Poker)',
  },
  {
    name: 'giveaway-forcer-resultat',
    description: '🔧 Force l\'annonce d\'un résultat de giveaway manuellement (Admin uniquement)',
    options: [
      { name: 'titre',    type: 3, description: 'Titre du giveaway',                                         required: true  },
      { name: 'gain',     type: 3, description: 'Gain (ex: Fraises ×5000)',                                  required: true  },
      { name: 'gagnant',  type: 6, description: 'Le membre gagnant',                                         required: true  },
      { name: 'salon',    type: 7, description: 'Salon où envoyer l\'annonce',                                required: true  },
      { name: 'participants', type: 4, description: 'Nombre de participants (affiché uniquement)',            required: false },
    ],
  },
  {
    name: 'giveaway-republier',
    description: '📢 Ré-annonce les résultats du dernier giveaway terminé (Admin et Modo)',
    options: [
      {
        name: 'id',
        type: 3,
        description: 'ID du giveaway (laisser vide = dernier giveaway terminé avec gagnants)',
        required: false,
      },
    ],
  },
  {
    name: 'recap',
    description: 'Publie le récapitulatif de la commande dans le ticket (Admin uniquement)',
  },
  {
    name: 'casino-debloquer',
    description: '🎰 Retire un joueur de toutes les parties casino en cours (Admin et Modo)',
    options: [
      {
        name: 'membre',
        type: 6,
        description: 'Le joueur à débloquer',
        required: true,
      },
    ],
  },
  {
    name: 'activer-booster',
    description: '🧬 Active un booster de reproduction sur une carte Legion',
  },
  {
    name: 'serveur-panel',
    description: 'Publie le panneau des 12 serveurs ARK Legion (Admin)',
  },
  {
    name: 'statut-maps',
    description: 'Publie ici le message unique des 12 cartes ARK, actualisé chaque minute (Admin)',
  },
  {
    name: 'reclamation-panel',
    description: '📋 Publie le panneau de réclamation dans ce salon (Admin uniquement)',
  },
  {
    name: 'anniversaire',
    description: '🎂 Enregistre ou modifie ta date d\'anniversaire',
  },
  {
    name: 'anniversaire-a-venir',
    description: '🎂 Affiche les 10 prochains anniversaires du serveur',
  },
  {
    name: 'route-infini',
    description: '🛣️ Affiche le compteur, le record et le classement de la Route de l\'Infini',
  },
  {
    name: 'encore-en-course',
    description: '🎯 Affiche les joueurs encore en course dans le quiz admin (Admin)',
  },
  {
    name: 'sondage',
    description: '📊 Crée un sondage avec réponses prédéfinies (Admin/Modo)',
    options: [
      { name: 'question', type: 3, description: 'La question posée dans le sondage', required: true },
      {
        name: 'reponses',
        type: 3,
        description: '2 à 10 choix de 55 caractères max, séparés par |',
        required: true,
        max_length: 1000,
      },
      { name: 'choix_multiple', type: 5, description: 'Autoriser plusieurs réponses par joueur', required: false },
      { name: 'ping_everyone', type: 5, description: 'Mentionner @everyone une seule fois à la publication', required: false },
      {
        name: 'duree',
        type: 3,
        description: 'Durée du sondage natif Discord (24 h par défaut, 32 jours maximum)',
        required: false,
        choices: [
          { name: '1 heure', value: '1h' },
          { name: '24 heures', value: '24h' },
          { name: '3 jours', value: '3d' },
          { name: '7 jours', value: '7d' },
        ],
      },
      { name: 'image', type: 11, description: 'Image facultative à afficher avec le sondage', required: false },
    ],
  },
  {
    name: 'sondage_autonome',
    description: '📊 Crée un sondage où les joueurs ajoutent leurs propres réponses (Admin/Modo)',
    options: [
      {
        name: 'question',
        type: 3,
        description: 'La question posée dans le sondage',
        required: true,
      },
    ],
  },
  {
    name: 'pari-créer',
    description: '⚽ Crée un match sur lequel les joueurs peuvent parier (Admin)',
    default_member_permissions: '8',
    options: [
      { name: 'nom', type: 3, description: 'Nom du match (ex: France vs Espagne)', required: true },
      { name: 'equipe_a', type: 3, description: 'Nom équipe A', required: true },
      { name: 'equipe_b', type: 3, description: 'Nom équipe B', required: true },
      { name: 'deadline', type: 3, description: 'Date/heure fermeture (ex: 2026-06-15 20:45)', required: true },
      { name: 'salon', type: 7, description: 'Salon où publier le match', required: true },
      { name: 'mise_min', type: 4, description: 'Mise minimum en diamants (défaut: 10)', required: false, min_value: 1 },
      { name: 'mise_max', type: 4, description: 'Mise maximum en diamants (0 = illimitée)', required: false, min_value: 0 },
      { name: 'mult_equipe', type: 3, description: 'Multiplicateur bonne équipe (défaut: 1.5)', required: false },
      { name: 'mult_exact', type: 3, description: 'Multiplicateur score exact (défaut: 4.0)', required: false },
    ],
  },
  {
    name: 'pari-résoudre',
    description: '🏁 Entre le résultat officiel d\'un match et distribue les gains (Admin)',
    default_member_permissions: '8',
    options: [
      { name: 'match_id', type: 3, description: 'ID du match (affiché dans l\'embed)', required: true },
      { name: 'vainqueur', type: 3, description: 'Équipe gagnante (ou "Nul")', required: true },
      { name: 'score', type: 3, description: 'Score exact (ex: 2-1)', required: true },
    ],
  },
  {
    name: 'pari-fermer',
    description: '🔒 Ferme manuellement les paris d\'un match (Admin)',
    default_member_permissions: '8',
    options: [
      { name: 'match_id', type: 3, description: 'ID du match', required: true },
    ],
  },
  {
    name: 'pari-classement',
    description: '🏆 Affiche le classement des parieurs',
  },
  {
    name: 'blindtest',
    description: '🎵 Jeu de Blind Test musical — devinez le titre et l\'artiste !',
    options: [
      {
        type: 1, // SUB_COMMAND
        name: 'start',
        description: '🎶 Lance une nouvelle partie de Blind Test (15 manches)',
      },
      {
        type: 1,
        name: 'stop',
        description: '⛔ Arrête la partie en cours (modérateurs uniquement)',
      },
      {
        type: 1,
        name: 'classement',
        description: '🏆 Affiche le classement global de toutes les parties',
      },
    ],
  },
];

// Ne pas annoncer de commande aux joueurs avant que la liaison avec le jeu
// soit testée et explicitement activée sur le bot Discord.
if (process.env.STARTER_PACK_LINK_ENABLED === 'true') {
  commands.push({
    name: 'starterpack',
    description: 'Lie ton compte ARK et récupère ton starter pack une seule fois',
    options: [
      { type: 1, name: 'lier', description: 'Crée un code temporaire pour lier ton compte en jeu' },
      { type: 1, name: 'statut', description: 'Vérifie la liaison et la remise de ton pack' },
      { type: 1, name: 'recevoir', description: 'Demande ton starter pack après avoir lié ton compte' },
    ],
  });
}

module.exports = commands;
