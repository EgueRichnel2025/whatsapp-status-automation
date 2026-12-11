# Maquettes HTML — Bibliothèque de contenus TRAME

Ouvrir `index.html` pour comparer les trois directions proposées :

- `option-01-grille.html` — Galerie visuelle : les aperçus des contenus sont prioritaires.
- `option-02-liste.html` — Registre éditorial : organisation compacte, dates, formats et statuts.
- `option-03-studio.html` — Atelier : sélection d’un contenu et aperçu vertical côte à côte.

## Aperçu local

Depuis la racine du dépôt :

```bash
python3 -m http.server 4175 --bind 127.0.0.1
```

Puis ouvrir :

`http://127.0.0.1:4175/design/mockups/content-library/index.html`

## Interactions de démonstration

- Recherche textuelle.
- Filtres par état (brouillon, prêt, archivé).
- Ouverture et fermeture du formulaire « Nouveau contenu ».
- Sélection d’un contenu et mise à jour de l’aperçu dans l’option 03.

Ces maquettes sont indépendantes de React, FastAPI et PostgreSQL. Les contenus sont fictifs ; aucune donnée n’est enregistrée et aucune publication WhatsApp n’est exécutée.


## État de l’intégration

L’option 01 (galerie visuelle) est intégrée dans React. La bibliothèque charge les contenus de l’espace actif depuis l’API, avec recherche, filtres, création et modification de brouillons texte.

Les créations peuvent aussi inclure une photo ou une vidéo. Sur l’instance locale de développement, les fichiers sont conservés hors du dossier public et leur consultation passe par une route API qui revérifie l’appartenance active à l’espace. Ce stockage local n’est pas un stockage cloud durable.

Les exemples fictifs de ces fichiers HTML restent des démonstrations visuelles indépendantes. L’application réelle n’affiche pas ces exemples.
