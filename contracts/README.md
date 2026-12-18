# Contrats entre services

Un contrat décrit ce qu'un **consommateur** envoie et lit chez un **fournisseur**. Le même fichier est
joué des deux côtés: si l'un des deux change sans l'autre, un test échoue avant le déploiement.

| Contrat | Consommateur | Fournisseur |
| --- | --- | --- |
| [order-menu](order-menu/order-menu.contract.json) | order-service (`internal/adapter/menuclient`) | menu-service (Go, `internal/adapter/http`) |
| [order-payment](order-payment/order-payment.contract.json) | order-service (`internal/adapter/paymentclient`) | payment-service (Go, `internal/adapter/http`) |
| [order-stock](order-stock/order-stock.contract.json) | order-service (`internal/adapter/stockclient`) | stock-service (.NET, `tests/Stock.Api.Tests`) |
| [order-franchise](order-franchise/order-franchise.contract.json) | order-service (`internal/adapter/franchiseclient`) | franchise-service (.NET, `tests/Franchise.Api.Tests`) |
| [analytics-order](analytics-order/analytics-order.contract.json) | analytics-service (Python, `app/adapter/clients/orders.py`) | order-service (Go, `internal/adapter/http`) |
| [payment-events](payment-events/payment-events.contract.json) (message `payment.succeeded`) | order-service (`internal/adapter/messaging`) | payment-service (`internal/adapter/postgres`) |
| [order-events](order-events/order-events.contract.json) (messages `order.*`) | delivery-service (`src/modules/delivery/messaging`) | order-service (`internal/adapter/postgres`) |
| [stripe-webhooks](stripe-webhooks/stripe-webhooks.contract.json) | Stripe (appelant externe, charges utiles au format réel) | payment-service (`internal/adapter/http`) |

## Fonctionnement

Chaque interaction du fichier JSON donne un nom, un état du fournisseur, la requête et la réponse attendue.

- **Côté consommateur** (`contract_test.go` d'order-service): un faux fournisseur ne répond qu'aux requêtes
  exactes du contrat (méthode, chemin, paramètres, en-têtes, corps). Le vrai client est exécuté contre lui.
  Un client qui change ce qu'il envoie échoue (`request not in the contract`).
- **Côté fournisseur** (test de contrat du fournisseur): chaque requête est rejouée contre le vrai routeur,
  les vrais handlers et les vrais validateurs, le fournisseur étant mis dans l'état demandé. La réponse doit
  garder le statut et tous les champs du contrat avec leur type JSON (champ renommé ou type changé: échec).
  Les champs en plus sont autorisés.
- **Valeurs exactes**: la clé `exact` d'une réponse liste les champs dont la valeur compte, pas seulement le
  type (par exemple `$.status` de order-payment: order-service ne confirme que sur `SUCCEEDED`; `$.status`
  d'order-stock: `SKIPPED_CANCELLED` déclenche un avertissement côté Order; `$.refusal` d'order-franchise: `CLOSED`, `PAUSED`, `OUTOFZONE`... deviennent des messages client).

Les tests vérifient aussi qu'ils détectent une rupture (les comparateurs sont testés, une mutation du code
fait bien échouer la suite).

## Contrats de messages (RabbitMQ)

Pour les événements, le fichier liste des `messages` (clé de routage, enveloppe complète `eventId`, `type`,
`occurredAt`, `data`) au lieu de requêtes. Le **producteur** construit chaque événement avec son code de domaine
et son sérialiseur d'outbox: chaque champ du contrat doit être là avec son type, les valeurs de `exact` identiques
(statuts, `fulfillment`, `cancelledBy`), et la clé de routage égale à `type`. Le **consommateur** donne chaque
message à son vrai parseur (confirmation de commande, création de livraison, notifications) et vérifie que ses
bindings couvrent les clés publiées.

## Webhooks Stripe

Stripe est l'appelant et n'est pas à nous: le contrat n'a donc qu'une seule copie, côté Payment. Chaque
interaction contient une charge utile au format Stripe (avec tous les champs que nous ne lisons pas), l'état de la
signature (`valid`, `invalid`, `missing`, `stale`) et ce que le service doit faire: statut HTTP, état du paiement,
événements publiés. La signature est calculée dans le test selon le schéma documenté par Stripe (HMAC-SHA256 de
`timestamp.payload`), indépendamment du code testé, et l'appel traverse le vrai routeur, le vrai vérificateur et les
vrais cas d'usage.

## Modifier un contrat

1. Éditer le fichier de référence dans `Front-web/contracts/<nom>/`.
2. Le recopier dans les deux dépôts, à l'identique:

| Contrat | Copie côté Order | Copie côté fournisseur |
| --- | --- | --- |
| order-menu | `Order-service/internal/adapter/menuclient/testdata/` | `Menu-service/internal/adapter/http/testdata/` |
| order-payment | `Order-service/internal/adapter/paymentclient/testdata/` | `Payment-service/internal/adapter/http/testdata/` |
| order-stock | `Order-service/internal/adapter/stockclient/testdata/` | `Stock-service/tests/Stock.Api.Tests/Contracts/` |
| order-franchise | `Order-service/internal/adapter/franchiseclient/testdata/` | `Franchise-service/tests/Franchise.Api.Tests/Contracts/` |
| analytics-order | `Analytics-service/tests/contracts/` | `Order-service/internal/adapter/http/testdata/` |
| payment-events | `Order-service/internal/adapter/messaging/testdata/` (consommateur) | `Payment-service/internal/adapter/postgres/testdata/` (producteur) |
| order-events | `Delivery-service/test/contracts/` (consommateur) | `Order-service/internal/adapter/postgres/testdata/` (producteur) |
| stripe-webhooks | _(Stripe n'est pas testé)_ | `Payment-service/internal/adapter/http/testdata/` |

```powershell
Copy-Item Front-web/contracts/order-stock/order-stock.contract.json Order-service/internal/adapter/stockclient/testdata/
Copy-Item Front-web/contracts/order-stock/order-stock.contract.json Stock-service/tests/Stock.Api.Tests/Contracts/
```

3. Lancer les deux suites: `go test ./internal/adapter/<package>/` dans Order et dans le fournisseur Go,
   `dotnet test tests/<projet>.Api.Tests` dans Stock-service et Franchise-service (le service Franchise a besoin de la base de fuseaux horaires: image SDK Debian, ou `apk add tzdata` sur Alpine).

Vérifier que les copies n'ont pas divergé (doit afficher `True`):

```powershell
$h = Get-FileHash Front-web/contracts/order-stock/order-stock.contract.json, Order-service/internal/adapter/stockclient/testdata/order-stock.contract.json, Stock-service/tests/Stock.Api.Tests/Contracts/order-stock.contract.json
($h.Hash | Select-Object -Unique).Count -eq 1
```

## Limites

- Les copies sont manuelles tant que les services vivent dans des dépôts séparés (un dépôt de contrats
  partagé ou Pact Broker supprimerait la recopie).
- Côté fournisseur, la comparaison porte sur la forme (champs et types), les valeurs listées dans `exact` et
  le statut HTTP. Les services s'appuient sur des faux dépôts en mémoire, pas sur une vraie base. Une réponse peut aussi fixer des en-têtes (`headers`, `absentHeaders`), par exemple la pagination `X-Next-Offset`.
- Prochains contrats: autres événements (`payment.failed`, `payment.refunded`, `order.*` pour les autres abonnés).
