# Cycle des demandes d’accès — tranche complémentaire

## Parcours institutionnel

1. Le lecteur reçoit l’UUID d’un document de son propriétaire et saisit une justification de 20 à 2 000 caractères. Les espaces seuls sont refusés. Aucun catalogue de documents non autorisés n’est exposé.
2. Le serveur vérifie l’habilitation, le département, les compartiments, le rôle `reader`, la publication et la non-expiration du document. Une demande déjà en attente ou un droit encore actif produit un conflit 409.
3. L’auteur peut annuler sa propre demande tant qu’elle est en attente. Une nouvelle demande devient ensuite possible.
4. Le propriétaire avec rôle `approver` prépare une approbation ou un refus. Il ne peut pas décider sur sa propre demande. Les actions affichées dans React proviennent des contrôles serveur ; elles ne remplacent jamais la réautorisation à chaque mutation.
5. Une approbation peut durer de 1 à 720 heures. Le serveur retient la plus proche des échéances : durée choisie, fin de l’habilitation du lecteur, expiration du document. L’habilitation du bénéficiaire et son rôle sont revérifiés à la décision.
6. Un refus exige un motif de 10 à 1 000 caractères. Un motif peut aussi accompagner une approbation. La décision et son échéance sont conservées dans la demande.
7. Le propriétaire habilité peut révoquer une autorisation depuis la demande qui l’a créée. Le serveur retire le droit, date la révocation et conserve le motif, la date de décision et l’échéance initiale. Les prochaines lectures sont refusées. Une copie déjà téléchargée ne peut pas être effacée à distance.

Après renouvellement, seule la nouvelle décision permet de révoquer le droit courant. Une demande expirée reste expirée et une révocation passée conserve sa date. Une action provenant d’un ancien écran est refusée avec le code 409 si le droit a déjà expiré, a été révoqué ou a été remplacé. Le propriétaire peut toujours révoquer un droit en cours si le bénéficiaire a perdu son habilitation.

Le registre présente création, traitement, motif et échéance, ainsi que les états en attente, actif, refusé, annulé, révoqué, expiré et suspendu. Une perte d’habilitation ne transforme pas une autorisation expirante en droit implicite. Le titre n’est renvoyé qu’à un propriétaire approbateur autorisé ou à un lecteur disposant réellement du droit de lecture. Un demandeur peut suivre son UUID et sa justification sans recevoir le titre protégé.

Les filtres et la recherche s’appliquent à la liste déjà autorisée. Les demandes sont ordonnées par création. Les dates historiques inconnues restent « Non renseignée » après migration.

## Démonstration publique

Dans « Demandes d’accès », un exercice en mémoire fournit une demande à décider, une demande personnelle à annuler et un accès fictif à révoquer. Les actions, compteurs, filtres, motifs et événements du journal évoluent pendant la visite. Le bouton « Réinitialiser l’exercice » restaure les demandes initiales. Un rechargement repart des exemples.

Aucun appel API, dépôt de fichier, compte réel, permission réelle ni stockage persistant de ces demandes n’est effectué. Les textes saisis restent dans l’état React de l’onglet. Ne pas saisir de contenu sensible. Cette simulation ne prétend pas tester Keycloak, PostgreSQL, ClamAV ou le KMS de production.

## API et migration

- `POST /api/v1/access-requests` : création, contrôles d’éligibilité et prévention des doublons en attente.
- `GET /api/v1/access-requests` : liste du demandeur ou du propriétaire approbateur avec actions autorisées et état courant.
- `POST /api/v1/access-requests/{id}/decision` : `{approve, hours, reason}` ; motif obligatoire pour un refus.
- `POST /api/v1/access-requests/{id}/cancel` : annulation par l’auteur d’une demande en attente.
- `POST /api/v1/access-requests/{id}/revoke` retire le droit lié à la décision après vérification du propriétaire approbateur et de la correspondance avec le droit courant. La réponse et le registre fournissent la date `revoked_at`.
- L’ancienne route `POST /api/v1/documents/{document_id}/revoke/{subject}` reste disponible pour les droits directs ou une décision unique. Après plusieurs approbations, elle répond 409 et invite le client à préciser la demande.

Avant de lancer le nouveau backend sur une base existante, sauvegarder puis exécuter `alembic upgrade head` depuis `apps/backend`. La révision `0002` ajoute `created_at`, `decision_reason` et `granted_until`, sans inventer de date pour les anciennes demandes. Un retour à `0001` retire ces nouvelles colonnes et leur contenu ; restaurer la sauvegarde pour retrouver ces détails après un retour arrière.

La révision `0003` ajoute la date de révocation et rattache chaque nouvelle autorisation à sa demande d’origine. Pour une autorisation ancienne, elle conserve la décision la plus récente si les dates permettent de l’identifier sans ambiguïté et si son échéance connue correspond au droit. Le droit initial du déposant reste indépendant des demandes. Aucune date de révocation antérieure n’est inventée. Une approbation historique sans lien démontrable avec une autorisation courante conserve son état de décision, sans action possible depuis le registre. La migration ne retire aucune autorisation existante. Une rétrogradation à `0002` retire les dates de révocation et les liens entre demandes et autorisations.

Les mutations prennent toutes d’abord un verrou sur le document dans PostgreSQL. La demande est relue après obtention du verrou pour arbitrer des décisions concurrentes. Les doublons existants avant cette version ne sont pas fusionnés automatiquement. SQLite ne valide pas ce comportement de verrouillage.

## Validation

- Tests API : droits, refus d’auto-approbation, annulation, motif obligatoire, prévention des doublons, échéances, perte de rôle, révocation, renouvellement et refus des actions devenues obsolètes.
- Migration : conservation des demandes et des droits, reprise des décisions identifiables, vérification des cas ambigus, retour arrière puis nouvelle migration.
- Tests PostgreSQL activés par `TEST_POSTGRES_URL` : demandes concurrentes et décisions contradictoires ; service PostgreSQL fourni dans le workflow CI.
- Navigateur : `node apps/frontend/scripts/check-access-workflow.mjs` après compilation ; création, doublon, approbation, refus, annulation, révocation, filtres et journal aux largeurs 320, 390, 768 et 1440 px. Le script vérifie qu’aucun appel API n’est émis par l’exercice public.

Les PDF publiés restent les dossiers de la version initiale ; ce complément décrit le nouveau parcours. Le journal SQL livré reste modifiable par un administrateur de base ; il ne constitue pas une preuve immuable ni une homologation.
