# Scénario de feu déterministe

[`scenario.json`](./scenario.json) fournit des exemples de contrats pour les tests et les mocks HTTP. Aucun import au démarrage, seed ou accès à la base de données n'est prévu.

- Trois cellules synthétiques adjacentes, toutes terrestres : A (`example-grid-v1:0:0`), B (`example-grid-v1:1:0`), C (`example-grid-v1:2:0`).
- Les identifiants stables suivent `grid:column:row`. `column` vaut respectivement 0, 1 et 2, et `row` vaut 0. Les coordonnées GPS sont des attributs géographiques, pas les identifiants des cellules.
- Coordonnées GeoJSON en `[longitude, latitude]`, polygones fermés. Le préfixe `example-grid-v1` identifie des données d'exemple ; ces rectangles ne représentent pas les cellules de la grille réelle `mt-utm18-50m-v1` et ne constituent pas une grille PostGIS de 50 m validée.
- `startRequest` désigne le centre de A ; `startResponse` et `initialCombustion` décrivent son ignition. Les deux `batches` ajoutent B puis C. Chaque combustion dure 10 000 ms.
- Les dates UTC sont fixes. Après le 11 novembre 2026 à 12:00:22 UTC, toutes ces combustions sont déjà terminées : ne pas utiliser ces dates comme ignitions actuelles. La future API utilise le temps réel de la base (`CURRENT_TIMESTAMP`), sans horloge accélérée.

Pour simuler le chargement de la grille, le futur endpoint renvoie `{ cells: scenario.cells }`, conforme à `FireGridResponseSchema`. Les trois cellules statiques contiennent `column`, `row` et `isWater`.

Chaque entrée de `snapshots` est une réponse complète `FireStateResponse`, avec `cellId`, `geometry` et `state` pour chaque cellule, sans `column`, `row` ni `isWater`. Par exemple, un mock HTTP renvoie `scenario.snapshots.afterFirstBatch`, plutôt que le fichier entier.

| Snapshot           | Heure UTC du 11 novembre 2026 | État attendu             |
| ------------------ | ----------------------------- | ------------------------ |
| `beforeIgnition`   | 11:59:59.999                  | Aucune cellule           |
| `initial`          | 12:00:00.000                  | A en feu                 |
| `afterFirstBatch`  | 12:00:05.000                  | A et B en feu            |
| `firstBurned`      | 12:00:10.000                  | A brûlée, B en feu       |
| `afterSecondBatch` | 12:00:12.000                  | A brûlée, B et C en feu  |
| `secondBurned`     | 12:00:15.000                  | A et B brûlées, C en feu |
| `completed`        | 12:00:22.000                  | A, B et C brûlées        |

Une cellule reste `burning` avant `ignitedAt + burnDurationMs`, puis devient `burned` dès cette limite incluse. Avant son ignition, elle est absente de la réponse. Les snapshots suivants conservent les cellules brûlées.

Les tests de contrats vérifient la structure des exemples. Ils ne prouvent ni la validité spatiale ou les dimensions en PostGIS, ni les requêtes SQL, les horodatages réels ou la persistance des combustions.
