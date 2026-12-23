# Pangolin

[Browse all Pi Roam plugins by edikabe](https://edikabe.github.io/pi-roam-plugins/)

Browse sites, domains and public or private resources. Create private hosts and web apps, preview edits and review deletions. The French-language panel requires **macOS** for Keychain access. This is an independent community plugin.

## Quick start

1. In Pi Roam → Plugins → Add plugin, paste `git:github.com/edikabe/pi-roam-pangolin`. Ask your agent to create a Pangolin panel.
2. As the Pi owner and panel admin, open **Connexion**, enter the HTTPS Integration API URL ending in `/v1` and the organization ID. Keep writes disabled, review the summary and confirm.
3. In macOS Keychain Access on the server, add a generic password to the login keychain. Use the exact service name shown in the panel, your organization ID as account and a least-privilege organization API key as password. Never use a root key. Click **Sites** to test.
4. Enable creation, edits or deletion separately if needed. By default a human editor must approve the preview within ten minutes. The owner can opt into **Exécuter sans confirmation humaine** to let agents apply permitted changes after the preview, including deletions if enabled. Share the panel only with trusted editors. See [Contributing](CONTRIBUTING.md) to run tests.

## Installation et utilisation

Auteur : edikabe. Dans Pi Roam, ajouter un panneau Pangolin par organisation. Configuration réservée au propriétaire de Pi avec le rôle Admin du panneau. Ne partager qu’avec des éditeurs de confiance : ils peuvent consulter les inventaires et, selon les autorisations, créer, modifier ou supprimer des ressources via leur agent.

1. Saisir l’URL HTTPS de l’Integration API (ex. `https://api.example.org/v1`) et l’identifiant d’organisation, pas le nom d’affichage. Cliquer sur **Voir le résumé et valider la configuration**, puis sur **Confirmer la configuration** pour enregistrer en lecture seule.
2. Dans Trousseaux d’accès sur le Mac qui exécute Pi, ajouter un mot de passe générique au trousseau de session. Copier le nom exact indiqué par le panneau (`edikabe.pangolin:` suivi de l’URL sans slash final), mettre l’identifiant d’organisation comme compte et la clé d’organisation comme mot de passe. Ne pas utiliser de clé root. Le plugin lit le secret via `security` sur macOS. Supprimer le panneau ne supprime pas le secret. Les panneaux visant le même couple URL/organisation partagent la clé.
3. Cliquer sur Sites, Privées ou Publiques. Chaque onglet requiert le droit de liste correspondant. Pour les créations il faut aussi le droit de création privée et activer la case dédiée. En cas de 429 attendre ; après une erreur de création, relire l’inventaire avant tout nouvel essai.
4. Demander à l’agent « Crée Grafana sur le site Maison, destination 192.0.2.1, port TCP 3000 ». L’outil vérifie le site et les doublons, crée un hôte privé, sans affectation explicite à des utilisateurs, rôles ou clients. Vérifier les accès hérités dans Pangolin.

Prévu pour l’API 1.28.3. Développement : SDK Pi Roam 1.10.0 local, `npm run check` et `npm test`. Les tests ne contactent pas de vrai serveur.

## Applications web privées

Demander par exemple « Crée une ressource privée HTTPS `app.example.org` vers `http://192.0.2.1:3000` sur Maison ». La clé doit aussi pouvoir lister les domaines et les ressources publiques pour vérifier le nom choisi. Les créations utilisent exclusivement la route privée. L’option `web` sépare `hostname` (nom DNS complet), `ssl` (HTTPS côté navigateur par défaut) et `scheme` (protocole interne). Vérifier les droits du client, le certificat et les noms acceptés par l’application après création.

## Modifier ou supprimer

Dans **Connexion**, le propriétaire Admin peut autoriser séparément la modification et la suppression. Les deux options sont désactivées par défaut, même si la création était déjà active. Elles concernent les éditeurs et leurs agents. La clé d’organisation doit permettre la liste et l’opération sur le type choisi.

Dans **Privées** ou **Publiques**, déplier une ressource. **Modifier** permet de changer le nom et l’état. Pour un hôte privé TCP ou web : destination et port (TCP unique uniquement pour les hôtes) ; pour le web privé : protocole interne HTTP/HTTPS. Pour une ressource web privée ou publique, **Sous-domaine** accepte le préfixe seul : `stats` remplace `grafana` dans `grafana.example.org`. Le domaine de base est conservé. La clé doit pouvoir lister les domaines et les deux inventaires pour vérifier les conflits. Les droits et les cibles publiques ne sont pas édités. **Supprimer** demande de recopier la phrase affichée. La suppression est définitive.

Via l’agent : « Désactive la ressource publique Grafana » ou « Supprime la ressource privée Grafana ». La phrase de suppression ne remplace pas la validation du résumé. Avant chaque opération, le plugin vérifie le type, l’ID et le nom dans l’inventaire de l’organisation. Après une erreur, actualiser avant de réessayer.

## Aperçu obligatoire et confirmation configurable

Création, modification ou suppression : le plugin prépare un résumé sans écrire dans Pangolin. Il indique l’organisation, la cible et les changements (avant → après). L’agent reçoit ce résumé et le panneau l’affiche. Par défaut, un éditeur humain doit **confirmer** ou **annuler** dans le panneau. Une seule demande est active par panneau, pendant 10 minutes. Une demande expirée ne peut plus être exécutée. Modifier la configuration annule la demande en attente.

Dans **Connexion**, le propriétaire Admin peut cocher **Exécuter sans confirmation humaine** (désactivé par défaut). Le résumé est toujours généré avant l’écriture. L’agent reçoit un identifiant à usage unique et peut appeler `apply` sans attendre votre accord. Le panneau affiche les différences pendant la saisie et ne demande plus de seconde validation. La phrase de suppression reste exigée dans le panneau. Cette option ne donne aucun droit supplémentaire mais concerne **toutes les opérations autorisées**, y compris les suppressions définitives. Les agents ont pour consigne de présenter le résumé avant `apply` ; le serveur ne peut pas vérifier sa lecture.

Avant l’écriture, le serveur relit les données et refuse d’appliquer un aperçu devenu obsolète. La vérification et l’écriture ne sont pas une transaction atomique dans Pangolin. Ne modifiez pas la même ressource en parallèle. Les consultations ne demandent pas de confirmation.
