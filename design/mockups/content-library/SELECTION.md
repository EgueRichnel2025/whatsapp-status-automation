# Sélection validée — Bibliothèque de contenus TRAME

- Fonctionnalité : bibliothèque de contenus de l’espace professionnel.
- Option retenue : **Option 01 — La galerie visuelle** (`option-01-grille.html`).
- Décision utilisateur : l’utilisateur a choisi explicitement l’option 1 le 11 décembre 2026.
- Direction : les aperçus des créations sont prioritaires ; les cartes montrent le visuel, le titre, le format et l’état du contenu.
- Interactions prévues : recherche, filtres par état, ouverture d’un contenu et création d’un nouveau contenu.
- Données de la maquette : exemples fictifs de démonstration, pas de données de production.
- Palette : identité TRAME (`#10271D`, `#13A46C`, `#80BD25`, `#C4D51A`, ivoire `#F4F1E9`).

## Intégration : garde-fous techniques

Le schéma PostgreSQL prévoit déjà `content_items` et `media_assets`, mais l’API actuelle n’expose pas encore les opérations de bibliothèque. Le README backend indique que les routes métier tenant-scoped restent bloquées jusqu’à l’ajout et aux tests de la dépendance de transaction tenant.

Ne pas afficher des créations fictives comme si elles étaient enregistrées. Ne pas activer de faux boutons de publication WhatsApp. L’intégration doit commencer par la frontière de sécurité tenant, les routes de lecture/création, puis le stockage privé des médias et enfin l’interface React.

## Contrôles avant mise en production

1. Authentification vérifiée côté API et appartenance active au tenant vérifiée à chaque requête.
2. Aucun `tenant_id` fourni par le navigateur n’est considéré comme preuve d’accès.
3. Les médias sont stockés dans un bucket privé avec des clés opaques tenant-scoped.
4. Les contenus et médias sont persistés et isolés entre entreprises.
5. Les tests couvrent l’accès autorisé, l’accès inter-tenant interdit, les erreurs et les limites de fichiers.
6. La publication WhatsApp reste désactivée tant que les conditions techniques et contractuelles ne sont pas validées.
