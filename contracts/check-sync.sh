#!/usr/bin/env bash
# Vérifie que chaque copie d'un contrat est identique à la référence de Front-web/contracts.
# Usage: contracts/check-sync.sh [DOSSIER_DES_DEPOTS]   (défaut: le dossier parent de Front-web)
# Les dépôts doivent être côte à côte: <DOSSIER>/Order-service, <DOSSIER>/Menu-service, ...
set -u
ROOT="${1:-$(cd "$(dirname "$0")/../.." && pwd)}"
REF_DIR="$(cd "$(dirname "$0")" && pwd)"

# contrat | copies (séparées par des espaces), relatives à ROOT
COPIES='order-menu|Order-service/internal/adapter/menuclient/testdata Menu-service/internal/adapter/http/testdata
order-payment|Order-service/internal/adapter/paymentclient/testdata Payment-service/internal/adapter/http/testdata
order-stock|Order-service/internal/adapter/stockclient/testdata Stock-service/tests/Stock.Api.Tests/Contracts
order-franchise|Order-service/internal/adapter/franchiseclient/testdata Franchise-service/tests/Franchise.Api.Tests/Contracts
analytics-order|Analytics-service/tests/contracts Order-service/internal/adapter/http/testdata
payment-events|Order-service/internal/adapter/messaging/testdata Payment-service/internal/adapter/postgres/testdata
order-events|Delivery-service/test/contracts Order-service/internal/adapter/postgres/testdata
stripe-webhooks|Payment-service/internal/adapter/http/testdata'

hash() { shasum -a 256 "$1" 2>/dev/null | cut -d' ' -f1 || sha256sum "$1" | cut -d' ' -f1; }
fail=0
while IFS='|' read -r name dirs; do
  ref="$REF_DIR/$name/$name.contract.json"
  [ -f "$ref" ] || { echo "ERREUR référence absente: $ref"; fail=1; continue; }
  want=$(hash "$ref")
  for d in $dirs; do
    f="$ROOT/$d/$name.contract.json"
    if [ ! -f "$f" ]; then echo "ABSENT  $name: $d"; fail=1
    elif [ "$(hash "$f")" != "$want" ]; then echo "DIFFÈRE $name: $d"; fail=1
    else echo "ok      $name: $d"; fi
  done
done <<< "$COPIES"
exit $fail
