# Installation SSDC-RDC et mode autonome

Le manifest déclare l’application en mode `standalone`, avec une identité et un périmètre propres à `/ssdc/` sur GitHub Pages. Les icônes PNG 192/512 px et Apple 180 px reprennent exactement l’emblème fourni dans une composition vectorielle, avec un badge SSDC en bas à gauche. Le favicon de l’onglet reprend l’emblème national sans badge.

L’écran de connexion propose une commande d’installation lorsque le navigateur expose son dialogue natif. Sinon, il présente les instructions d’ajout à l’écran d’accueil/Dock. Une installation reste un choix de l’utilisateur, soumis aux possibilités du navigateur et de l’OS ; aucune prise en charge absolue de tous les appareils n’est revendiquée.

Le service worker précharge exclusivement la liste des fichiers statiques produite au build. Il ignore les appels API, les méthodes autres que GET, les autres origines, les requêtes portant Authorization, les URL avec query (notamment le retour OIDC) et tous les chemins absents de la liste statique. Les tokens, documents, réponses API et décisions d’accès ne sont pas stockés dans Cache Storage ou localStorage. Le navigateur mémorise les préférences d’affichage et de son et l’empreinte de la version acceptée pour ce chemin de déploiement.

Hors connexion, une navigation vers la racine peut afficher le shell statique ; la démo synthétique reste utilisable. L’authentification et les opérations institutionnelles exigent la connexion au serveur. Les PDF de présentation et du manuel sont des ressources publiques.

## Mise à jour obligatoire

La compilation associe une empreinte SHA-256 aux ressources de l’application. L’empreinte est publiée dans la page HTML, le service worker et le fichier `app-version.json`. Ce fichier de contrôle de version reste hors du précache. Il est interrogé sur la même origine, sans identifiants et sans réutiliser le cache. Le client vérifie le nom du projet, le chemin de déploiement et le format de l’empreinte. Cette comparaison identifie une version et ne constitue pas une signature de l’éditeur.

À la première visite, la version affichée sert de référence. Par la suite, le contrôle se fait au lancement, toutes les minutes au premier plan, au retour dans l’application et à la reconnexion. « Vérifier les mises à jour » est disponible sur la page de connexion et dans le menu. Une réponse invalide ou un échec de connexion ne suffit pas à déclencher le blocage.

Une nouvelle version détectée ouvre une fenêtre obligatoire. La touche Échap et un clic à l’extérieur ne permettent pas de l’écarter. Si un formulaire contient une saisie, il est possible de revenir une fois au formulaire pendant deux minutes. L’utilisateur doit confirmer toute perte de saisie. Aucune copie du contenu de ce formulaire n’est enregistrée localement. Les écritures vers l’API doivent se terminer avant l’installation.

« Mettre à jour maintenant » attend la version attendue du service worker puis recharge la page si nécessaire. Si la nouvelle page est déjà chargée après une réouverture, le bouton confirme sa mise en service. Si le téléchargement échoue, rétablir la connexion puis réessayer. Une page déjà ouverte sur une version antérieure à l’introduction du contrôle doit être rechargée une fois.

Les ressources du frontend sont publiques et restent consultables dans le cache après déconnexion. Aucune habilitation n’est décidée par le service worker. Une future fonction de documents hors ligne nécessiterait une conception spécifique, une politique institutionnelle et de nouvelles vérifications de sécurité.

## Validation
`npm run build`, puis `node --test scripts/test-pwa.mjs` depuis apps/frontend. Avec Chromium installé pour Playwright, lancer également `node scripts/check-release.mjs` pour simuler un changement de version et une réouverture hors connexion. Les tests vérifient le manifest, les icônes, le précache statique et les voies qui doivent contourner le worker. Tester également l’installation réelle sur les appareils cibles avant une recette institutionnelle.

Références : [MDN — installation PWA](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable), [WebKit — applications web](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/).
