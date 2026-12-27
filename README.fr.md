# Pangolin

[English](README.md) · [Tous les plugins Pi Roam d’edikabe](https://edikabe.github.io/pi-roam-plugins/)

Consultez les sites, domaines et ressources publiques ou privées. Créez des hôtes et des applications web privés, préparez des ressources publiques HTTPS désactivées, prévisualisez les modifications et vérifiez les suppressions. Ce plugin communautaire indépendant nécessite **macOS** pour accéder au trousseau.

Le panneau suit la langue choisie dans Pi Roam ou celle du navigateur en mode automatique (anglais et français, anglais par défaut). Le changement s’applique sans rouvrir le panneau, y compris aux aperçus partagés. Les noms, adresses, identifiants, valeurs de protocole et statuts bruts de Pangolin restent inchangés.

## Installation et utilisation

Dans Pi Roam → Plugins, ajouter `git:github.com/edikabe/pi-roam-pangolin`, puis demander à l’agent de créer un panneau Pangolin par organisation. Configuration réservée au propriétaire de Pi avec le rôle Admin du panneau. Ne partager qu’avec des éditeurs de confiance : ils peuvent consulter les inventaires et, selon les autorisations, créer, modifier ou supprimer des ressources via leur agent.

1. Dans **Connexion**, saisir l’URL HTTPS de l’Integration API (ex. `https://api.example.org/v1`) et l’identifiant d’organisation, pas le nom d’affichage. Cliquer sur **Voir le résumé et valider la configuration**, puis sur **Confirmer la configuration** pour enregistrer en lecture seule.
2. Dans Trousseaux d’accès sur le Mac qui exécute Pi, ajouter un mot de passe générique au trousseau de session. Copier le nom exact indiqué par le panneau (`edikabe.pangolin:` suivi de l’URL sans slash final), mettre l’identifiant d’organisation comme compte et la clé d’organisation comme mot de passe. Ne pas utiliser de clé root. Le plugin lit le secret via `security` sur macOS. Supprimer le panneau ne supprime pas le secret. Les panneaux visant le même couple URL/organisation partagent la clé.
3. Cliquer sur **Sites**, **Domaines**, **Privées** ou **Publiques**. Chaque onglet requiert le droit de liste correspondant. Pour les créations privées il faut aussi le droit de création privée et activer la case dédiée. En cas de 429 attendre ; après une erreur de création, relire l’inventaire avant tout nouvel essai.
4. Demander à l’agent « Crée Grafana sur le site Maison, destination 192.0.2.1, port TCP 3000 ». L’outil vérifie le site et les doublons, crée un hôte privé, sans affectation explicite à des utilisateurs, rôles ou clients. Vérifier les accès hérités dans Pangolin.

Prévu pour l’API 1.28.3. [Développement](CONTRIBUTING.fr.md) : SDK Pi Roam 1.10.0 local, `npm run check`, `npm test`, `npm run test:page` et `node --test test/panel.test.mjs`. Les tests ne contactent pas de vrai serveur.

## Préparer une ressource publique HTTPS

Dans **Connexion**, cocher **Autoriser les agents à créer des ressources publiques HTTPS et leurs cibles désactivées**, puis confirmer la configuration. Cette autorisation distincte est désactivée par défaut, même après migration. Elle ne donne pas les droits généraux de modification ou de suppression. La clé doit pouvoir lister les sites, domaines et les deux inventaires, créer, lire et modifier les ressources publiques, lister et créer les cibles.

Exemple : « Prépare une ressource publique HTTPS désactivée nommée Démo sur Maison, `demo.example.org` vers `http://192.0.2.1:8080`. » L’outil `create_public` attend `siteId`, `name`, `hostname` (nom complet sous un domaine vérifié), `destination` (IP ou FQDN), `port` et `scheme` (`http` ou `https` interne). Le HTTPS externe est obligatoire. L’aperçu et les réglages de confirmation habituels s’appliquent.

**Pangolin 1.28.3 peut activer brièvement la ressource vide.** Le plugin ne transmet aucune destination à la création. Il désactive la ressource et contrôle son identité, le HTTPS, sa désactivation et l’absence de cible avant d’ajouter une cible désactivée. Il relit ensuite les deux objets. Ces appels ne sont pas atomiques. En cas d’erreur, vérifier la ressource et les cibles dans Pangolin avant toute nouvelle tentative : des objets incomplets peuvent subsister. Aucune suppression ni relance automatique.

**Ce n’est pas un partage temporaire.** Avant d’activer la cible et la ressource, vérifier les modes de connexion, les sessions, la connectivité, le certificat et l’expiration éventuelle dans Pangolin. La création et la protection ne déclenchent ni activation ni expiration automatique.

## PIN, mot de passe et attributions SSO

Activer séparément la protection des accès dans **Connexion** (désactivée par défaut). Les éditeurs et leurs agents pourront lister les identifiants des utilisateurs et les rôles de l’organisation. La clé d’organisation doit permettre de lister et lire les ressources publiques et, selon le besoin, `setResourcePincode`, `setResourcePassword`, `setResourceUsers` ou `setResourceRoles`. Pour le SSO, autoriser aussi les listes correspondantes de l’organisation et de la ressource. La création protégée exige également le droit de création publique.

- À la création, demander « Prépare Démo avec un PIN aléatoire » (`create_public`, option `protection` : `pin`, `password`, `users` ou `roles`). Pour une ressource **publique HTTPS désactivée** avec sa propre politique, déplier la ligne dans **Publiques** ou demander à l’agent d’utiliser `protect`. Les ressources actives et les politiques partagées sont refusées.
- Le propriétaire de Pi, administrateur du panneau, doit confirmer l’aperçu sous dix minutes, **même en mode automatique**. Ne jamais saisir de secret dans le chat. Choisir la génération ou saisir un PIN à six chiffres ou un mot de passe de 12 à 100 caractères dans le panneau. Le secret généré s’y affiche une seule fois pendant 60 secondes maximum. Le plugin ne l’enregistre ni dans les aperçus ni dans les réglages.
- Si le SSO est actif, utiliser `access_directory` et transmettre les `ids` sous forme de chaînes pour **remplacer une liste complète**. Une liste vide supprime les attributions non administratrices de cette liste sur une ressource existante uniquement. Les rôles administrateurs, l’autre liste et les autres modes de connexion sont conservés. Les rôles Pangolin ne sont pas les groupes d’un fournisseur d’identité externe.

Le plugin vérifie les attributions obtenues ou l’identifiant du secret, pas une connexion réelle. Un identifiant inchangé ne permet pas de confirmer le remplacement. Le PIN ou le mot de passe n’est pas un second facteur ; d’autres modes de connexion ou des sessions existantes peuvent encore donner accès. En cas d’échec, contrôler Pangolin avant de réessayer. Ne pas supposer que seuls les utilisateurs sélectionnés ont accès.

## Applications web privées

Demander par exemple « Crée une ressource privée HTTPS `app.example.org` vers `http://192.0.2.1:3000` sur Maison ». La clé doit aussi pouvoir lister les domaines et les ressources publiques pour vérifier le nom choisi. Les créations utilisent exclusivement la route privée. L’option `web` sépare `hostname` (nom DNS complet), `ssl` (HTTPS côté navigateur par défaut) et `scheme` (protocole interne). Vérifier les droits du client, le certificat et les noms acceptés par l’application après création.

## Modifier ou supprimer

Dans **Connexion**, le propriétaire Admin peut autoriser séparément la modification et la suppression. Les deux options sont désactivées par défaut, même si la création était déjà active. Elles concernent les éditeurs et leurs agents. La clé d’organisation doit permettre la liste et l’opération sur le type choisi.

Dans **Privées** ou **Publiques**, déplier une ressource. **Modifier** permet de changer le nom et l’état. Pour un hôte privé TCP ou web : destination et port (TCP unique uniquement pour les hôtes) ; pour le web privé : protocole interne HTTP/HTTPS. Pour une ressource web privée ou publique, **Sous-domaine** accepte le préfixe seul : `stats` remplace `grafana` dans `grafana.example.org`. Le domaine de base est conservé. La clé doit pouvoir lister les domaines et les deux inventaires pour vérifier les conflits. Les droits et les cibles publiques ne sont pas édités. **Supprimer** demande de recopier la phrase affichée. La suppression est définitive.

Via l’agent : « Désactive la ressource publique Grafana » ou « Supprime la ressource privée Grafana ». La phrase de suppression ne remplace pas la validation du résumé. Avant chaque opération, le plugin vérifie le type, l’ID et le nom dans l’inventaire de l’organisation. Après une erreur, actualiser avant de réessayer.

## Aperçu obligatoire et confirmation configurable

Création, modification ou suppression : le plugin prépare un résumé sans écrire dans Pangolin. Il indique l’organisation, la cible et les changements (avant → après). L’agent reçoit ce résumé et le panneau l’affiche. Par défaut, un éditeur humain doit **confirmer** ou **annuler** dans le panneau. Une seule demande est active par panneau, pendant 10 minutes. Une demande expirée ne peut plus être exécutée. Modifier la configuration annule la demande en attente.

Dans **Connexion**, le propriétaire Admin peut cocher **Exécuter sans confirmation humaine** (désactivé par défaut). Le résumé est toujours généré avant l’écriture. L’agent reçoit un identifiant à usage unique et peut appeler `apply` sans attendre votre accord. Le panneau affiche les différences pendant la saisie et ne demande plus de seconde validation. La phrase de suppression reste exigée dans le panneau. Cette option ne donne aucun droit supplémentaire mais concerne les opérations autorisées **sauf la protection des accès**, y compris les suppressions définitives. Les agents ont pour consigne de présenter le résumé avant `apply` ; le serveur ne peut pas vérifier sa lecture.

Avant l’écriture, le serveur relit les données et refuse d’appliquer un aperçu devenu obsolète. La vérification et l’écriture ne sont pas une transaction atomique dans Pangolin. Ne modifiez pas la même ressource en parallèle. Les consultations ne demandent pas de confirmation.
