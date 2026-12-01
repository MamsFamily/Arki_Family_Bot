---
name: Reprise des annonces Discord
description: Éviter de renvoyer une annonce après un envoi Discord réussi mais un checkpoint de sauvegarde échoué.
---

Une annonce dont l’envoi est incertain ne doit pas être renvoyée sans vérifier les permissions effectives du bot et l’historique du salon.

**Why:** Discord peut renvoyer un historique vide lorsque le bot n’a pas `ReadMessageHistory`, même s’il peut envoyer des messages. Ce résultat ne prouve pas l’absence d’une annonce précédente. Le dédoublonnage par nonce ne couvre qu’une fenêtre récente et ne suffit pas après une reprise tardive.

**How to apply:** Persister une intention d’envoi avant de contacter Discord. Lors d’une reprise, exiger les droits de voir le salon et de lire son historique, puis rechercher le message de ce bot avec un identifiant stable de commande. Si l’absence ne peut pas être établie, afficher un échec explicite sans renvoyer l’annonce. Garder cette reprise indépendante du paiement et des crédits d’inventaire déjà enregistrés.

Pour le calendrier de l’Avent, recréer un message introuvable exige une demande administrateur explicite, même si l’erreur Discord 10008 est confirmée avec les permissions nécessaires.

**Why:** une suppression peut être volontaire ; la mise à jour quotidienne ne doit pas republier le calendrier de sa propre initiative. La récupération du message ne doit jamais réinitialiser les ouvertures ou les cadeaux.

**How to apply:** une mise à jour automatique signale le message manquant ; seule une nouvelle demande de publication peut autoriser sa recréation. Un envoi dont la confirmation manque reste bloqué pour vérification, y compris après redémarrage.

Si le salon du calendrier change, vérifier l’absence de l’ancien message dans son salon d’origine, avec les permissions nécessaires, avant d’autoriser sa recréation dans le nouveau salon du même serveur.

**Why:** rechercher l’ancien identifiant dans le nouveau salon produirait une erreur 10008 même si l’ancien message existe toujours. Un changement de salon ne doit ni créer deux calendriers ni remettre les cadeaux à zéro.

**How to apply:** si l’ancien message existe encore ou si son absence ne peut pas être vérifiée, refuser la nouvelle publication avec une explication. Ne pas supprimer l’ancien message automatiquement.