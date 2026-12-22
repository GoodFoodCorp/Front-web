# Tests de bout en bout GoodFood

Parcours **commande en retrait** (`PICKUP`), **commande en livraison** (`DELIVERY`), **stock** et **promo** joués à travers le
front (nginx), donc via les vrais services: auth, franchise, menu, order, payment, stock, delivery.

| Fichier | Niveau | Ce qu'il prouve |
| --- | --- | --- |
| `tests/order-pickup.api.spec.ts` | API | Parcours complet (inscription, commande, paiement, préparation, remise), prix du catalogue, idempotence, droits, transitions interdites, annulation |
| `tests/order-delivery.api.spec.ts` | API | Commande en livraison: la course naît de l’événement RabbitMQ à la fin de la préparation, le livreur accepte, récupère et remet avec le code à 4 chiffres du client (un mauvais code est refusé), gains du livreur; le code n’est visible que du client, aucune donnée client avant acceptation, rôles et accès |
| `tests/stock.api.spec.ts` | API | Ingrédient, plat et recette créés par le test: la commande ne touche pas au stock, le paiement le consomme selon la recette et la quantité, un stock insuffisant refuse la commande (409) sans rien consommer, l’annulation d’une commande payée le rend, droits sur les routes de stock |
| `tests/promo.api.spec.ts` | API | Codes créés par le siège: prévisualisation, réduction portée par la commande, consommation au paiement seulement, refus (inconnu, expiré, futur, désactivé, sous le minimum), quota global, une fois par client, utilisation rendue à l’annulation, droits, offre de bienvenue publique |
| `tests/order-pickup.ui.spec.ts` | Navigateur | Inscription, choix d'un plat, panier « À emporter », paiement sans carte, suivi après préparation; visiteur non connecté |

## Lancer

Prérequis: Docker, Node 20+, et les dépôts des services clonés à côté de Front-web (la pile les construit).

```powershell
cd Front-web/e2e-tests
npm install
npx playwright install chromium
npm run stack:up      # construit et démarre la pile jetable (port 3300), 5 à 10 min la première fois
npm test              # API + navigateur
npm run stack:down    # arrête et supprime la pile et ses volumes
```

`npm run test:api` ou `npm run test:ui` pour un seul niveau; `npm run report` ouvre le rapport HTML.

## La pile jetable (`docker-compose.e2e.yml`)

Isolée de la pile de développement: projet `goodfood-e2e`, réseau et volumes propres, port **3300**,
aucun `.env` des services lu. Secrets et mots de passe de test uniquement.

- **Paiement**: `PAYMENT_GATEWAY=fake`, toute intention réussit, aucun appel à Stripe.
- **Livraison**: delivery-service avec son MongoDB; itinéraires (`ROUTING_DISABLED`) et géocodage
  (`GEOCODER_URL` non joignable) désactivés, rattrapage périodique coupé (`RECONCILE_INTERVAL_MS=0`)
  pour prouver que la course vient bien de l’événement. Le livreur est le compte de démo `livreur@example.com`.
- **Promo**: promo-service avec son PostgreSQL; le siège de démo est `admin@example.com`.
- **Absents**: user, reservation, analytics, assistant, mobile.
  Les parcours n'en dépendent pas (la création du profil à l'inscription est
  « best-effort »).
- **Données**: franchise-service crée les restaurants, menu-service le menu de départ, auth-service les
  comptes de démo (dont `manager@example.com`, rattaché à « Good Food République »).

## Viser un autre environnement

```powershell
$env:E2E_BASE_URL = "https://staging.example.com"; npm test
```

L'environnement doit offrir le compte manager de démo et un restaurant avec un menu. À éviter sur
la production: les tests créent des comptes et des commandes (non nettoyés).

## Ce qui n'est pas couvert

Géocodage et itinéraires réels, vrai Stripe, factures par email, promos, réservations,
suivi en temps réel (Socket.IO), annulation d’une course, retraits du livreur, application mobile.

## Écarts révélés par ces tests

- **promo-service ignorait `is_active=false` à la création**: `NewPromoCode` forçait `IsActive: true`, un code créé
  inactif était donc actif. Corrigé dans `Promo-service/internal/domain/promo.go` (le formulaire du siège envoie toujours
  le champ); le test crée maintenant un code inactif directement.

- **JWT d'auth-service**: order-service (et les autres) exigent `iss=goodfood-auth`, `aud=goodfood-api`
  et `typ=access`; le dépôt d'auth-service (MS-CICD-EXAMPLE) ne les émettait pas, donc toute commande répondait 401.
  Corrigé dans `MS-CICD-EXAMPLE/internal/tokens/tokens.go`.
- **Cookie de session**: auth-service pose désormais des cookies de session; les helpers `register`/`login` utilisent un contexte jetable pour qu'ils ne fuient pas vers les appels «sans jeton». `register`/`login` sont limités à 60 appels par minute et par IP (429): les helpers réessaient et, en CI, le test navigateur attend 61 s.
  HttpOnly que cet auth-service ne pose pas encore (il renvoie les jetons en JSON). Un rechargement
  de page déconnecte donc: le test navigue sans recharger (`goClient`).
- **Horaires**: les restaurants sont ouverts de 11:00 à 23:00 (Europe/Paris) et refusent toute commande
  en dehors. Les tests ouvrent le restaurant de 00:00 à 23:59 avant de commander.
