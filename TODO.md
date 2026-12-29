# Tâches

## À faire en priorité (finalisation du MVP)

- [ ] **Déployer** : créer le projet Supabase, appliquer la migration, déployer
      sur Vercel, configurer les URL d'authentification (voir README).
- [ ] Tester sur un vrai iPhone et un vrai Android (installation, hors ligne,
      reconnexion dans l'application installée).
- [ ] Réorganisation manuelle des articles d'une liste (glisser-déposer ou
      boutons monter/descendre) ; la colonne `position` existe déjà.
- [ ] Fusion de produits en double (réaffecter articles, achats et prix).
- [ ] Import d'un export JSON (restauration).

## Améliorations identifiées

- [ ] Content-Security-Policy dans `vercel.json` / `netlify.toml`.
- [ ] Mode sombre (`prefers-color-scheme`).
- [ ] Lister les conflits par élément dans l'écran concerné (pas seulement dans Réglages).
- [ ] Découper le bundle JS (supabase-js ~ 60 % du poids).
- [ ] Sauvegarde planifiée hors Supabase (GitHub Action `pg_dump` hebdomadaire
      vers un stockage privé) — attention aux secrets.
- [ ] Suppression complète du compte depuis l'application (fonction Edge avec
      clé serveur, jamais dans le client).
- [ ] Changement de foyer actif quand un utilisateur appartient à plusieurs foyers.
- [ ] Tests de composants React (Testing Library) pour les écrans clés.
- [ ] Lint (ESLint) dans la CI.

## Phase 2 (voir ROADMAP)

- [ ] Migration `budgets`, `suggestion_states`, `list_recurrences`.
- [ ] Module `domain/stats` (agrégations par mois/catégorie/enseigne) + tests.
- [ ] Module `domain/suggestions` (intervalles d'achat, confiance) + tests.
- [ ] Module `domain/basket` (comparaison de paniers) + tests.
- [ ] Écran Statistiques (5ᵉ onglet ou section de l'Accueil).
- [ ] Interface des références commerciales (marque, format, code-barres).

## Fait

- [x] Analyse du dépôt (vide hormis un README d'une ligne).
- [x] Documents de conception : README, ARCHITECTURE, DATABASE, ROADMAP, TODO.
- [x] Schéma SQL, RLS, fonctions, 48 tests SQL des droits d'accès.
- [x] Base locale, file d'envoi, moteur de synchronisation, fusion par champ.
- [x] Interface MVP complète (voir ROADMAP, phase 1).
- [x] PWA : manifeste, icônes, service worker, invite de mise à jour.
- [x] Tests : unitaires (57), intégration Supabase (1 scénario complet),
      navigateur à deux utilisateurs (13 étapes).
- [x] CI GitHub Actions, configuration Vercel et Netlify.
