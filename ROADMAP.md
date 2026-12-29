# Feuille de route

Chaque phase reste compatible avec les données des phases précédentes
(migrations additives uniquement).

Légende : ✅ fait et testé · 🟡 partiel · ⬜ à faire

## Phase 1 — MVP utilisable

| # | Fonctionnalité | État | Vérification |
|---|---|---|---|
| 1 | Installation PWA (manifeste, icônes, service worker) | ✅ | build PWA ; page d'aide iPhone/Android |
| 2 | Interface mobile responsive | ✅ | captures iPhone 13 / Pixel 7 (Playwright) |
| 3 | Authentification e-mail + mot de passe, réinitialisation | ✅ | e2e |
| 4 | Création d'un foyer | ✅ | SQL + e2e |
| 5 | Invitation d'un deuxième utilisateur (code, partage) | ✅ | SQL + intégration + e2e |
| 6 | Listes de courses partagées (modèles, duplication, archives) | ✅ | e2e |
| 7 | Ajout rapide (langage naturel, autocomplétion, fréquents) | ✅ | unitaires + e2e |
| 8 | Catégories personnalisables (ordre des rayons) | ✅ | — |
| 9 | Validation des courses (quantités, prix réels, hors liste) | ✅ | unitaires + SQL + e2e |
| 10 | Historique des achats, consultation et correction | ✅ | e2e |
| 11 | Enregistrement manuel des prix, prix par enseigne | ✅ | unitaires + e2e |
| 12 | Synchronisation entre deux utilisateurs (temps réel) | ✅ | intégration + e2e |
| 13 | Persistance des données | ✅ | e2e (réouverture) |
| 14 | Hors ligne pour les listes, synchronisation fiable | ✅ | 11 scénarios + e2e (rechargement hors ligne) |
| 15 | Déploiement accessible depuis les téléphones | 🟡 | configuration prête (Vercel/Netlify) ; **déploiement à faire avec vos comptes** (README) |

Compléments livrés : export JSON/CSV, gestion des conflits visible, détection
des doublons de produits, mode courses avec écran maintenu allumé, mise à jour
de l'application contrôlée par l'utilisateur.

Reste dans le périmètre MVP (voir TODO) : réorganisation manuelle des articles
par glisser-déposer, fusion de doublons, import JSON.

## Phase 2 — Analyse et optimisation

- Tableau de bord des dépenses (mois, évolution, par enseigne) — graphiques SVG
  simples, sans bibliothèque lourde.
- Statistiques par catégorie et par produit ; distinction claire **mesuré**
  (achats) / **estimé** (consommation).
- Historique des prix (courbe par produit et enseigne).
- Comparaison entre enseignes et **comparaison de paniers** : coût estimé d'une
  liste par enseigne avec prix normalisés, produits sans prix signalés, date des
  prix utilisés, économies potentielles, limites affichées. Jamais de prix inventé.
- Références commerciales (marques, formats, codes-barres) dans l'interface.
- Suggestions de renouvellement : intervalle moyen entre achats, quantité
  moyenne, prochaine date estimée, indice de confiance ; accepter / ignorer /
  reporter / désactiver par produit.
- Budgets mensuels (global et par catégorie), alertes de dépassement.
- Listes récurrentes (modèle + périodicité).

## Phase 3 — Gestion avancée

- Stocks facultatifs : quantités, emplacements, dates limites, seuils.
- Mouvements de stock (entrées automatiques à la validation des courses,
  sorties déclarées) ; aucune décrémentation supposée sans la marquer « estimée ».
- Alertes de seuil et suggestions tenant compte des stocks.
- Scan de codes-barres (BarcodeDetector + repli JS pour iOS).
- Analyse fine de la consommation.
- Import JSON / CSV, restauration complète, sauvegarde planifiée.

## Phase 4 — Fonctionnalités intelligentes

- Lecture de tickets de caisse (photo → extraction → vérification obligatoire).
- Recettes, planification des repas, liste générée depuis les ingrédients en
  tenant compte des stocks.
- Suggestions avancées (saisonnalité, événements).
- Intégrations de prix externes fiables et légalement accessibles.
- Optimisation des courses entre plusieurs magasins.
