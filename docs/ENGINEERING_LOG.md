# Engineering log

This log records dated implementation evidence, observed failures, fixes, and unresolved limitations. It distinguishes local checks from production readiness.

## 2026-12-10 — PostgreSQL foundation and tenant isolation

### PostgreSQL installation and migration

- Installed PostgreSQL 18.7 (Ubuntu 18.7-0ubuntu0.26.04.1) on the local Ubuntu 26.04.1 workstation.
- Started and enabled the PostgreSQL service.
- Created the disposable development database `whatsapp_status_dev`.
- Applied `database/migrations/0001_initial_schema.sql` successfully.
- Verified 13 public tables, 13 tables with RLS enabled, 13 tables with FORCE ROW LEVEL SECURITY, and 16 policies.

### Non-login application role and isolation tests

- Provisioned `whatsapp_app` as a non-login, non-superuser role with `NOBYPASSRLS`.
- Added rollback-only fixtures for two users, two tenants, separate WhatsApp mock connections, content, and publications.
- `bash database/scripts/test-local-db.sh` completed successfully.
- Observed PASS: tenant A cannot see tenant B rows in the tested tables.
- Observed PASS: cross-tenant insert rejected by RLS.
- Observed PASS: mixed-tenant relation rejected by composite foreign key.
- Observed PASS: duplicate tenant-scoped publication idempotency key rejected.
- Fixture transaction ended with ROLLBACK; fixtures were not retained.

### Restricted API login and local secret handling

- Created `whatsapp_api` as a login role inheriting `whatsapp_app`.
- Verified through a password-authenticated TCP connection: current user is `whatsapp_api`, `rolsuper=false`, `rolbypassrls=false`, and membership in `whatsapp_app` is true.
- Initial secret-file setup wrote `backend/.env` onto the external project volume. The volume reports as `fuseblk` and did not honor chmod; despite a requested mode 600, `stat` reported 755.
- Corrective action: copied the environment file to the local ext4 home configuration directory `~/.config/whatsapp-status-automation/backend.env`, confirmed directory mode 700 and file mode 600, and removed the copy from the external project volume.
- Updated `database/scripts/setup-local-api-login.sh` to store future secrets under `${XDG_CONFIG_HOME:-$HOME/.config}`, verify directory/file permissions, refuse overwrites, generate a random password, and not print it.
- The credential file is outside the Git repository. No password was printed in terminal output or committed.

### Backend foundation

- Added the independent `backend/` service using Python 3.14, FastAPI 0.162.7, Uvicorn 0.56.0, Psycopg 3.3.10, Psycopg Pool 3.3.4, Pytest 9.2.0, Ruff 0.17.7, and a committed `uv.lock`.
- Implemented `GET /health/live` and `GET /health/ready`; both include a response correlation ID.
- Automated tests: 7 passed. Ruff lint and formatting checks passed.
- Initial Pytest run tried to auto-load a global ROS pytest plugin and failed because the workstation did not have `osrf_pycommon`. Project tests pass with `PYTEST_DISABLE_PLUGIN_AUTOLOAD=1`, avoiding unrelated system plugins.
- Test suite emits two third-party deprecation warnings: FastAPI telemetry's OpenTelemetry logging import and Starlette's legacy httpx TestClient integration. They did not fail tests.
- Live Uvicorn smoke test on `127.0.0.1:8000`: `/health/live` returned HTTP 200; `/health/ready` returned HTTP 200 with database reachable; `/openapi.json` listed only the two health endpoints.

### Current limitations and next work

- No bearer-token authentication or tenant membership resolution is implemented yet.
- No business CRUD endpoints are exposed. This is intentional until tenant authorization is in place.
- No scheduler, media storage adapter, worker, or WhatsApp provider publishing implementation is active.
- The RLS tests validate isolation under trusted transaction-local tenant context; they do not protect against a fully compromised application database credential that can issue arbitrary SQL and forge its own custom session settings. The API must set tenant context only after verifying identity and membership server-side, and SQL must remain parameterized.
- Live WhatsApp integration remains blocked pending the documented policy/legal gate.


## 2026-12-10 — OIDC authentication and tenant onboarding slice

- Added PyJWT 2.15.1 with cryptography support to the backend lock. JWT verification obtains public keys from the configured JWKS URL and validates an explicit RS256/ES256 allowlist, exact issuer, audience, expiration, issued-at, subject, and optional not-before claims. Tokens over 16 KiB are rejected. Explicit `email_verified: false` is rejected.
- Stable local identity is `issuer|subject`; email is mutable profile data and is not used as an identity key.
- Added `GET /v1/me` with server-side identity synchronization, plus `GET /v1/tenants` and `POST /v1/tenants` for listing and creating businesses. No route accepts a client-supplied tenant ID as authorization.
- Added migration `0002_authentication_and_tenant_provisioning.sql`: user RLS can see the currently authenticated subject; profile insertion/update is subject-bound; column-level grants prevent the application role from changing auth_subject, user status or identifiers; a SECURITY DEFINER function atomically creates a tenant and its initial active owner membership after checking the same user ID + auth subject.
- Added `schema_migrations` ledger and local application script; the migration itself is written but has not yet been applied to the local database.
- Added JWT tests for valid RSA token, bad issuer, bad audience, expiry, invalid/missing claims, unverified email, wrong signing key, disallowed HS256 and JWKS outage classification. Tenant-input tests cover slug, name, timezone and unexpected fields.
- Current backend test suite: 28 passed. Ruff lint and format checks pass. Two dependency deprecation warnings remain from FastAPI telemetry / Starlette TestClient.
- Identity provider selection remains open. The private environment file has no AUTH_ISSUER/AUTH_AUDIENCE/AUTH_JWKS_URL values yet. Protected routes therefore fail closed with 503 until a provider is selected and configured.
- The API has not yet been tested end-to-end with a real OIDC access token. Migration 0002 and the extended tenant-provisioning SQL tests are still pending local administrator execution.
- Important boundary: PostgreSQL custom transaction-local context is trusted application context, not cryptographic proof against a fully compromised API database credential. JWT validation and membership checks must happen before setting it; SQL must remain parameterized.


## 2026-12-10 — First installable application client

- Product direction clarified: the client should behave as an installable application, not only as a simple web link.
- Selected an installable Progressive Web App (PWA) as the first client delivery; native Android packaging can follow after the PWA journey is validated.
- Scaffolded `frontend/` with React 19, TypeScript, Vite 8, and the Supabase JS browser client. Supabase Auth is configured with the project's public publishable key only; the private Supabase secret and PostgreSQL credentials are not used by the browser.
- Implemented sign-up, email confirmation redirect, password sign-in, persisted browser session, sign-out, profile synchronization, business workspace creation, and a responsive workspace dashboard against the existing FastAPI endpoints.
- Added PWA manifest, 192x192 and 512x512 app icons, standalone display metadata, and a minimal service worker. It precaches only the application shell and explicitly bypasses API paths, Auth paths, and cross-origin Supabase calls to keep private data and tokens out of the cache.
- Added a Vite development proxy from `/api` to the local FastAPI service on port 8000.
- npm install with `vite-plugin-pwa` was attempted but failed on a registry network error after approximately four minutes. The plugin was removed from the chosen implementation; a small native manifest/service-worker implementation avoids this extra dependency. A clean base dependency installation and build are still pending.
- Real Supabase sign-up is not yet verified. Before the email confirmation test, add `http://127.0.0.1:5173/**` to Supabase Auth's redirect URL allow list.
- Content, scheduling, WhatsApp connection, publication history, and native app-store distribution remain out of scope for this initial client slice. Live WhatsApp publishing remains blocked by the policy/legal gate.


### Verification and follow-up fixes

- The dependency install initially stalled on the npm registry. A first attempt with `vite-plugin-pwa` failed because of network timeouts. The plugin was removed; a native manifest and small service worker provide the required installable PWA behavior without adding a PWA plugin dependency.
- The base frontend install succeeded on retry. `package-lock.json` was generated, including pinned React, Vite, TypeScript, Supabase JS, Oxlint and Node type definitions.
- The first TypeScript build identified a missing `@types/node` dependency required by the Vite config. Added the Node 22 type package, refreshed the lockfile, and reran the build successfully.
- Final frontend validation: `npm run build` passed (62 modules transformed); `npm run lint` passed with 0 warnings and 0 errors.
- Production preview returned HTTP 200 for `/`, `/manifest.webmanifest`, `/sw.js`, `/pwa-icon-192.png`, and `/pwa-icon-512.png`. The manifest parsed as JSON with `display=standalone`. No environment file was found in the production bundle.
- The service worker precaches only the app shell and excludes cross-origin requests plus same-origin `/api/*` and `/auth/*` requests. It does not cache authentication tokens or customer API payloads.
- The Vite dev proxy was tested: `/api/health/live` returned HTTP 200 from the FastAPI service.
- A deliberately malformed bearer token exposed a backend error path that had not been covered by the original fake-JWKS tests. PyJWKClient parsed the malformed JWT header before signature verification, raising `jwt.PyJWTError` outside the existing error mapping and causing HTTP 500.
- Fixed the JWKS key-lookup boundary to map malformed PyJWT inputs to `InvalidAccessToken`; added a real-PyJWKClient regression test. Backend tests now report 30 passed; Ruff check and format check pass.
- Repeated HTTP verification after restarting FastAPI: direct `/v1/me` and the Vite-proxied `/api/v1/me` both return HTTP 401 with `INVALID_ACCESS_TOKEN` for a malformed bearer token. Health and readiness endpoints return HTTP 200.
- Real Supabase user signup and email confirmation remain unverified. Before the test, allowlist `http://127.0.0.1:5173/**` and `http://127.0.0.1:4173/**` in Supabase Auth URL Configuration, then use a dedicated test email account.


## 2026-12-10 — Interface art direction revision

- User feedback: the first PWA screen looked too much like a generic AI-generated SaaS template. The feedback was about the visual identity, not the underlying product flow.
- Removed the remote Google Fonts imports; the frontend no longer depends on an external font request to render its identity.
- Replaced the forest-green gradient hero, rounded checkmark logo, pastel card grid and pill tabs with an editorial workbench language: warm paper background, ink-black rail, vermilion accent, serif display headline, monospaced metadata and thin dividers.
- Reworked the sign-in screen around a clearly labelled fictitious 9:16 restaurant-status composition, so the product demonstrates its actual use case rather than listing generic benefits.
- Reworked the dashboard navigation and upcoming modules as a numbered list with honest availability labels instead of generic feature cards. WhatsApp connection is still visibly marked as unavailable pending the provider/legal gate.
- Updated French interface copy to a consistent formal register.
- Visual inspection completed from Firefox screenshots at desktop (1440px) and narrow viewport (500px capture). The page adapts to a stacked layout; the desktop retains its two-column editorial composition.
- Frontend production build and Oxlint are rerun after the visual pass; install/auth/API behavior remains unchanged.

## 2026-12-10 — Écran de connexion rapproché de la référence WhatsApp

- Inspection de la capture `WhatsApp Image 2026-12-10 at 22.12.32.jpeg` fournie dans le dossier Téléchargements. La direction retenue reprend les éléments observables : paysage plein écran, panneau translucide centré, contour clair, champs larges avec icônes, case de mémorisation, bouton vert et accès à l'inscription.
- Remplacement de l'ancien écran d'authentification en deux colonnes par un panneau unique en verre dépoli sur fond paysage (`frontend/public/login-landscape.jpg`, image 2400 × 1440).
- Le formulaire garde les vraies contraintes Supabase : connexion par adresse e-mail et mot de passe. L'inscription demande le nom et prénom, l'adresse e-mail et le mot de passe. L'icône du mot de passe permet d'afficher/masquer sa valeur.
- La case de mémorisation conserve uniquement l'adresse e-mail dans le stockage local du navigateur ; le mot de passe n'est jamais mémorisé par cette fonctionnalité.
- Ajustement de la taille verticale des champs, du bouton, des espacements et de la carte pour retrouver les proportions de la capture. Le panneau reste centré et sans débordement horizontal.
- Vérification visuelle Firefox : bureau 1440 × 874, panneau 430 × 506 ; fenêtre étroite capturée à 500 × 758 (limite minimale de taille de fenêtre Firefox), panneau de connexion 380 × 458 et panneau d'inscription 380 × 488. Les deux modes affichent respectivement 2 et 3 champs et aucun débordement horizontal n'a été détecté.
- Validation technique : `npm run build` réussi, `npm run lint` réussi avec 0 avertissement et 0 erreur, `git diff --check` réussi. Ces vérifications couvrent le rendu et la compilation ; elles ne remplacent pas un test de connexion avec un compte Supabase réel.

## 2026-12-10 — Lisibilité du formulaire de connexion

- Retour utilisateur : texte saisi, placeholders et textes secondaires trop petits et peu visibles sur le panneau paysage.
- Taille effective vérifiée dans Firefox : saisie et placeholders à 16 px (blanc), texte d'introduction à 13–15 px, case de mémorisation à 14 px, lien d'inscription/connexion à 13–14 px et bouton à 16 px.
- Renforcement du contraste : panneau en verre dépoli avec fond sombre translucide (`rgba(12,24,17,.62)`), champs avec fond sombre translucide, contour clair et curseur blanc. Le texte saisi est blanc.
- Test navigateur avec valeur d'exemple saisie dans les champs : couleur de texte calculée `rgb(255,255,255)`, placeholder `rgba(255,255,255,.98)`, taille 16 px. Le contenu saisi est lisible sur la capture Firefox.
- Vérification des modes connexion et inscription sur desktop et viewport étroit : panneau d'inscription 552 px (desktop) / 512 px (étroit), pas de débordement horizontal.
- `npm run build`, `npm run lint` (0 warning, 0 error) et `git diff --check` réussis. Aucun identifiant réel n'a été saisi et aucun test d'authentification serveur n'a été déclenché.

## 2026-12-10 — Refonte de l’accueil professionnel et du tableau de bord

- Inspection de la dernière capture utilisateur (`Capture d’écran du 2026-12-10 23-10-39.png`) : il s’agissait de l’étape initiale après connexion, avant la création du premier espace professionnel. L’écran était trop étroit, trop vide et utilisait une direction visuelle sans rapport avec l’écran de connexion.
- Refonte de l’ouverture d’espace : arrière-plan paysage, en-tête translucide, panneau principal en deux zones, présentation sombre avec repères à gauche et formulaire clair à droite. Les deux champs et le fuseau horaire restent reliés au même endpoint `createTenant`; aucune règle métier ni validation serveur n’a été contournée.
- Harmonisation du tableau de bord : navigation vert profond, accueil illustré avec le même paysage, hiérarchie typographique agrandie, espace actif et modules avec textes plus lisibles. La mention de la connexion WhatsApp non activée est conservée.
- Vérification Firefox sur structure de rendu isolée avec les mêmes classes et composants : bureau 1440 × 874, panneau d’ouverture 1120 × 580 (entièrement visible) ; fenêtre étroite 500 × 758, panneau empilé 914 px et premier champ visible dans le premier écran. Aucun débordement horizontal sur les deux tailles. Le tableau de bord a également été contrôlé en vue bureau et étroite.
- Tests de compilation et qualité : `npm run build` réussi, `npm run lint` avec 0 avertissement et 0 erreur, `git diff --check` réussi.

## 2026-12-10 — Diagnostic du lien de confirmation Supabase

- Consultation en lecture seule des journaux du projet autour de la création du compte. Le premier `GET /verify` (23:08:44, heure du Bénin) a été traité sans erreur ; un `POST /token` a ensuite été traité (23:08:50). Deux appels ultérieurs au même endpoint `/verify` (23:08:55 et 23:09:27) ont répondu `403`, `One-time token not found` / `Email link is invalid or has expired`.
- Interprétation : le lien de confirmation est à usage unique ; les appels ultérieurs ont été rejetés après le premier traitement. L’utilisateur a pu se connecter ensuite et arriver à l’ouverture de son espace professionnel. Cette séquence est compatible avec une première consommation du lien suivie d’un ou plusieurs clics supplémentaires ; elle ne permet pas d’attribuer avec certitude le premier appel à un navigateur ou à un service d’aperçu d’e-mail.
- Le `emailRedirectTo` actuel est `window.location.origin`, donc `http://127.0.0.1:5173` pendant le développement local. Cette adresse n’est accessible que depuis le même ordinateur qui exécute Vite ; un téléphone ou un autre ordinateur interprète `127.0.0.1` comme sa propre adresse locale.
- Amélioration du parcours d’erreur : l’application lit les fragments d’erreur Supabase, les retire de l’URL et affiche une explication pour les liens déjà utilisés/expirés. L’écran connexion propose de renvoyer l’e-mail avec `supabase.auth.resend({ type: 'signup', ... })` si nécessaire.
- Vérification navigateur avec un fragment d’erreur simulé : message explicite visible, fragment retiré de l’URL et bouton de renvoi activé après saisie d’une adresse. Aucun e-mail réel n’a été envoyé durant le test.


## 2026-12-11 — Intégration de la maquette 02 dans React

- Validation utilisateur de la maquette 02 « Accueil photo » et de son image Manus. Intégration de cette composition dans le vrai composant `WorkspaceSetup` : bandeau photographique, titre, bloc descriptif, formulaire et fuseau horaire.
- Image ajoutée à `frontend/public/workspace-setup-photo.jpeg` (1728 × 576). Sur mobile, l'image passe au-dessus du bandeau de titre et du formulaire.
- Comportement métier conservé : génération automatique du slug depuis le nom, édition manuelle du slug avec normalisation, contraintes HTML (longueur et motif), fuseau `Africa/Porto-Novo`, appel `createTenant(session, { name, slug, timezone })`, remontée d'erreur et état de chargement. Aucun contournement d'authentification ou d'API.
- Vérification navigateur du balisage et des styles intégrés : bureau 1440 × 874 (bandeau 1180 × 365), vue étroite Firefox 500 × 758 (photo 488 × 250), chargement de l'image (1728 px source), dégradé du bouton conforme et aucun débordement horizontal.
- Service worker : version du cache portée à `status-app-shell-v2`; image ajoutée au shell précaché et servie depuis ce cache. Les requêtes `/api/*` et `/auth/*` restent explicitement hors interception/caching.
- Validation technique : `npm run build` réussi, `npm run lint` réussi avec 0 avertissement et 0 erreur, `git diff --check` réussi.


## 2026-12-11 — Retrait des éléments de marque non validés

- Retour utilisateur : le nom « STATUS / STUDIO » n'a jamais été choisi. Il avait été introduit par l'assistant comme nom provisoire sans validation. Il ne doit pas être présenté comme le nom du produit.
- Suppression de l'en-tête de l'étape de création d'espace : plus de bouton « Se déconnecter » à cet endroit et aucune fausse dénomination en haut de page. La fonction de déconnexion reste disponible dans le tableau de bord.
- Retrait du texte « STATUS / STUDIO » du composant de marque partagé et du pied de l'écran de connexion. Le symbole géométrique existant reste provisoire jusqu'au choix du véritable logo.
- Nettoyage des maquettes non retenues et du prompt photo : aucun nom de marque présumé.
- Nouveau prompt Manus BRAND_PROMPT.md : demande uniquement un symbole autonome, sans lettres, mots ni nom inventé. Le nom commercial est explicitement indiqué comme non défini.

## 2026-12-11 — Workspace synchronization outage and recovery

- User screenshot showed the authenticated session shell followed by the generic message `La requête n’a pas abouti.`
- Traced the frontend request path: `VITE_PRODUCT_API_URL=/api`; Vite dev/preview proxy forwards `/api/*` to `http://127.0.0.1:8000` after removing the `/api` prefix.
- Evidence of root cause: no process was listening on `127.0.0.1:8000`; direct `/health/live` connection was refused and the same request through Vite returned `502 Bad Gateway`. PostgreSQL was accepting connections. The private backend environment file existed under `~/.config/whatsapp-status-automation/backend.env` with mode `600`; database and Supabase OIDC settings were present.
- Recovery: started Uvicorn using the private environment file and the project's `backend/.venv`. Direct `/health/live` returned HTTP 200; `/health/ready` returned HTTP 200 with `database=reachable`; Vite-proxied `/api/health/live` returned HTTP 200.
- Reopened the frontend with the existing browser origin/session. Backend access logs then confirmed authenticated `GET /v1/me` and `GET /v1/tenants` each returned HTTP 200. The session, identity synchronization and tenant lookup therefore succeeded; no account reset or re-registration was needed.
- Preventive frontend improvement: if a proxy returns 502/503/504 without the API's JSON error envelope, the client now reports the HTTP status and reminds the developer to start FastAPI on port 8000 instead of displaying only a generic failure.
- Added root README instructions to start the backend and frontend in separate terminals and to check the live/readiness probes.
- Operational note: FastAPI is a separate local process and must be running whenever the frontend needs authenticated workspace data. The API process was restarted for this session; no system-wide service or automatic boot unit was installed.

## 2026-12-11 — Dashboard accent alignment with TRAME palette

- Reviewed the user's latest dashboard screenshot after workspace synchronization recovered. The business card for `Pop's Food` still showed a vermilion left rule and a vermilion separator dot, inherited from the earlier editorial UI palette.
- Updated the shared accent tokens from vermilion to TRAME green: primary `#13A46C`, dark `#0E7C50`, wash `#E3F3EA`; the `--olive` token now uses the approved secondary green `#80BD25`.
- Kept semantic error feedback red through a separate `--danger` token so an error state is not mistaken for a brand accent.
- Replaced legacy lime shades in dashboard/navigation details with the official `#C4D51A`, and aligned the dark dashboard surfaces with `#10271D`.
- This is a styling-only adjustment: no page structure, authentication, database or API behavior was changed.

## 2026-12-14 — Pagination de la bibliothèque et contrôle de taille des médias

- Audit de la bibliothèque : le frontend récupérait au maximum 100 contenus puis filtrait les statuts en mémoire. Au-delà de 100 éléments, les contenus supplémentaires n'étaient pas accessibles dans l'interface, même si le total affiché était supérieur.
- Correction : la requête de la galerie utilise maintenant le filtre de statut côté API, une taille de page de 24 éléments et l'offset correspondant. Les compteurs « Brouillons / Prêts / Archivés » restent calculés séparément sur l'ensemble des résultats de la recherche. Ajout des contrôles « Précédent / Suivant » et adaptation mobile.
- Correction du formulaire média : un fichier de plus de 25 Mio est refusé dès sa sélection dans le navigateur, avec un message explicite et sans tentative d'envoi. Le contrôle serveur de 25 Mio reste la protection de référence.
- Validation après modification : 53 tests backend réussis ; Ruff check réussi ; Ruff format check confirme 16 fichiers formatés ; Oxlint réussi (0 avertissement, 0 erreur) ; build TypeScript/Vite réussi (64 modules transformés) ; `git diff --check` réussi.
- Deux avertissements de dépendances restent visibles lors de pytest : dépréciation de `opentelemetry._logs` dans FastAPI Telemetry et de l'usage de `httpx` avec `starlette.testclient`. Ils n'affectent pas le résultat des 53 tests.
- Vérification locale : `GET /health/live` retourne HTTP 200 ; `GET /health/ready` retourne HTTP 200 avec `database=reachable` ; Vite répond HTTP 200 sur `127.0.0.1:5173`.
- Limite restante : les essais manuels complets dans le navigateur avec une session Supabase et des contenus réels (création, modification, recherche, navigation sur plusieurs pages et import/aperçu média) ne sont pas encore consignés. Les tests automatisés backend et le build ne remplacent pas ce parcours de bout en bout.
- Commit de code : `3fd368e fix: paginate content library and validate uploads`, poussé sur `main`.

## 2026-12-14 — Vérification de la session et limite du parcours navigateur

- Démarrage de l'API locale avec l'environnement privé existant : `/health/live` HTTP 200 et `/health/ready` HTTP 200 avec `database=reachable`. Le frontend a été déplacé de `127.0.0.1:5173` vers son origine de session habituelle `127.0.0.1:4173` pour respecter le stockage Supabase existant.
- Firefox a ouvert l'application sur cette origine. Les journaux FastAPI confirment `GET /v1/me` HTTP 200 et `GET /v1/tenants` HTTP 200 depuis le navigateur normal. Le libellé de rôle affiché dans le tableau de bord est `PROPRIÉTAIRE`.
- Correction d'un faux positif de test : le tableau de bord contient déjà le texte « Bibliothèque de contenus » dans la liste des modules. Le premier script avait pris cette présence textuelle pour la preuve que la vue de bibliothèque était montée, alors que son sélecteur de navigation ne ciblait pas le bouton réel « 02 Contenus ». Ce résultat ne prouve donc pas l'ouverture de `ContentLibrary`.
- La tentative suivante d'automatisation de la vue après authentification n'a pas été poursuivie, car elle nécessitait une manipulation directe de données de session privées. Aucune valeur de jeton n'a été affichée dans les journaux.
- Aucun contenu ni média réel n'a été créé, modifié ou supprimé pendant cette session.
- Conclusion vérifiée : la session et la synchronisation du compte/espace répondent correctement, et le compte dispose du rôle propriétaire. La validation manuelle de la vue `ContentLibrary` (recherche, filtres, pagination, édition, import et aperçu de médias) reste à effectuer dans Firefox.
