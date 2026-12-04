---
name: Calendrier de l’Avent Arki
description: Règles choisies par l’utilisateur pour les cadeaux quotidiens et le visuel du calendrier.
---

Le calendrier couvre les 24 premières journées de décembre, heure de Paris. Une case manquée est définitivement perdue : l’utilisateur a précisé « Non si ils en ont loupés elles sont perdus ».

Le cadeau est commun par défaut. L’utilisateur souhaite aussi pouvoir programmer certains jours deux ou trois cadeaux différents donnés aléatoirement ; l’exception est un tirage individuel parmi les possibilités du jour.

Les cadeaux doivent prendre en charge les objets de l’inventaire, les items occasionnels nommés et les rôles pour la journée. Un rôle déjà possédé avant l’ouverture ne doit pas être retiré par le calendrier.

Certains jours doivent également pouvoir offrir un ticket de tombola représenté par 🎫. L’inscription est automatique dès sa réception. Chaque ticket reçoit un numéro (ticket 1, ticket 2, ticket 3, etc.), conservé durablement avec le joueur auquel il appartient. Le résultat du tirage doit afficher le numéro du ticket gagnant et le nom de la personne.

À l’ouverture de la case, annoncer le ticket gagné, son numéro, le nom du lot renseigné par l’utilisateur et le tirage automatique le lendemain à 9 h, heure de Paris, y compris le 25 décembre pour les tickets du 24. L’utilisateur a précisé « 9h00 du matin heure de Paris », remplaçant le déclenchement manuel initial.

Un gagnant reste éligible aux tombolas suivantes : l’utilisateur a explicitement retiré l’exclusion après un gain. Après chaque tirage, les tickets de tous les participants, gagnant compris, disparaissent des soldes et de l’historique visible des inventaires. Le registre interne du tirage reste conservé. Le gagnant reçoit un seul objet occasionnel `[libre]` dont le nom correspond au lot, sans créditer séparément le contenu du lot configuré.

Le calendrier doit aussi apparaître sur l’accueil du Nexus, avec le jour courant et les cases passées. L’utilisateur veut pouvoir ouvrir sur le site ou Discord, jamais les deux : le compte Discord et le registre d’ouvertures doivent être communs, pas deux quotas synchronisés après coup.

L’utilisateur a ensuite fourni une illustration tropicale enneigée de Noël avec logo Arki Family et cadres dorés, en précisant « Voilà ce que je veux exactement ». Utiliser cette illustration approuvée comme base, et non une nouvelle interprétation simplifiée. Le calendrier public comporte 24 cases et suit les dates, pas les ouvertures individuelles : l’ouverture d’un joueur ne doit pas empêcher les autres d’obtenir leur cadeau.

L’utilisateur souhaite un visuel plus joli et festif et des numéros disposés aléatoirement plutôt que dans l’ordre. Après explication de la limite des images Discord, il a renoncé aux cases cliquables : conserver le bouton d’ouverture unique.

L’utilisateur a demandé de retirer l’ajout de photo du Dashboard, devenu inutile avec l’illustration approuvée. Il souhaite tester comme un joueur sur Discord et a choisi une simulation sans gains : ne créditer aucun objet, n’attribuer aucun rôle et ne pas consommer une ouverture réelle pendant les tests.

**Why:** l’utilisateur a défini ces règles, confirmé l’absence de rattrapage et choisi la suppression de l’historique d’inventaire des tickets avec un gain remis en objet occasionnel.

**How to apply:** conserver les règles lors des évolutions du calendrier ; distinguer la reprise d’une livraison réellement enregistrée d’un rattrapage de case jamais ouverte.
