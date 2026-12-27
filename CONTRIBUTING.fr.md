# Contribuer

[English](CONTRIBUTING.md) · Français

## Installer les outils

Utilisez Node.js 26.15.1 ou plus récent et le SDK de Pi Roam 1.10.0. Cette version du SDK n’était pas disponible sur le registre npm public lors des tests. Un simple `npm install` peut échouer avec `E404`.

Avec une distribution locale de Pi Roam, définissez `PI_MODULES` sur le chemin absolu du dossier `node_modules` contenant `@earendil-works/pi-roam` et les bibliothèques Web de Pi. Sur Mac, cherchez le runtime actif sous `~/Library/Application Support/Pi/runtime/` et utilisez son dossier `pi-roam/node_modules`. Depuis la racine du dépôt :

```sh
: "${PI_MODULES:?Indiquez le dossier node_modules de la distribution Pi Roam}"
npm install --no-save --ignore-scripts \
  "$PI_MODULES/@earendil-works/pi-roam" \
  "$PI_MODULES/@earendil-works/elanor-react" \
  "$PI_MODULES/react" "$PI_MODULES/react-dom" \
  "$PI_MODULES/@types/react" "$PI_MODULES/@types/react-dom"
npm run check
npm test
npm run test:page
node --test test/panel.test.mjs
```

Cette commande utilise le SDK installé sans enregistrer de chemins propres à la machine dans le manifeste. Le verrou npm local est ignoré car il peut contenir ces chemins. Ne versionnez pas le runtime. Utilisez `npm run format` pour formater le code, puis relisez vos modifications avant de les valider.

Les tests simulent les réponses de Pangolin. N’incluez jamais d’organisation, de clé API, d’hôte ni d’export du Trousseau réels dans les données de test. Toute écriture externe doit passer par l’aperçu et le processus de validation. L’accord humain est requis sauf si le propriétaire l’a explicitement désactivé.

Pour chaque modification d’interface, mettez à jour l’anglais et le français ensemble. Vérifiez les deux langues dans Pi Roam, y compris les erreurs et les libellés accessibles.
