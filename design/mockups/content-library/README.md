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

## Décision attendue

La maquette choisie sera notée dans `SELECTION.md`. L’intégration réelle ne commencera qu’après validation de l’interface et définition du contrat de stockage des contenus et médias.
