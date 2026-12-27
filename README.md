# Payment events receiver

What is the state of this payment right now? An easy question, until its events come mixed up or more than once.

Here is one payment of 150 SAR, as its events might arrive:

| Arrives | State after it |
| --- | --- |
| Refund of 50 | Partly refunded. The full amount is not known yet. |
| Paid 150 | Partly refunded, 50 of 150 |
| The same refund of 50 again | No change |
| Created, late | No change |
| Refund of 100 | Refunded |

Any other order ends in the same state.

## How it works

Events go in on the left. The state comes out on the right.

```mermaid
flowchart LR
    provider(["Payment<br/>provider"]) --> signature{"Signature<br/>correct?"}
    signature -- yes --> valid{"Valid<br/>event?"}
    signature -- no --> e401["401"]
    valid -- yes --> events[("All events,<br/>each stored once")]
    valid -- no --> e400["400"]
    events --> rules["Rules"] --> state(["State of<br/>the payment"])
```

- **In:** `POST /webhooks/payments` only checks and stores. If the database is down it answers 500, so the provider sends the event again.
- **Out:** `GET /payments/{payment_id}` works out the state from all the events, each time someone asks. The state itself is never stored, so it cannot be out of date.

The rules, where the first line that fits wins:

| The payment has | State |
| --- | --- |
| Refunds that reach the full amount | `refunded` |
| Smaller refunds | `partially_refunded` |
| A paid event | `paid` |
| A failed event | `failed` |
| Only a created event | `created` |

## Run it

Built with NestJS, Fastify and TypeScript. You need Node 22.18, 24 or 26 and [pnpm 12](https://pnpm.io/installation), but no Docker and no database.

```bash
pnpm install
pnpm dev     # the service, with its own temporary database
pnpm test    # all tests, with a real database
```

Without pnpm 12, write `npx pnpm@12` instead of `pnpm`.

To try the example of the task, start the service with the secret of the task: `WEBHOOK_SECRET=... pnpm dev`

<details>
<summary>Send an event by hand</summary>

While `pnpm dev` runs, paste this in a second terminal:

```bash
URL=http://localhost:8080
BODY='{"id":"evt_1","type":"payment.paid","created_at":"2026-12-22T10:15:30.000Z","data":{"payment_id":"pay_1","amount":15075,"currency":"SAR"}}'
SIGNATURE=$(printf %s "$BODY" | openssl dgst -sha256 -hmac whsec_test -r | cut -d' ' -f1)

curl $URL/webhooks/payments -H "X-Signature: $SIGNATURE" -d "$BODY"
curl $URL/payments/pay_1
```

The two answers, with the amount in halalas:

```json
{"received":true}
{"payment_id":"pay_1","status":"paid","amount":15075,"refunded_amount":0,"currency":"SAR"}
```

</details>

<details>
<summary>Use your own database, or test a deployed service</summary>

- Your own PostgreSQL: create an empty database, copy `.env.example` to `.env`, fill it in, then run `pnpm build && pnpm migrate && pnpm start`.
- Another port or secret: `PORT=3000 WEBHOOK_SECRET=... pnpm dev`
- Test with your own PostgreSQL: `TEST_DATABASE_URL=postgresql://... pnpm test`
- Test a deployed service: `SERVICE_URL=https://... WEBHOOK_SECRET=... pnpm test`

The last two leave test events in the database.

</details>

## Deploy it

It runs on Cloud Run with PostgreSQL on Cloud SQL, in Doha. A new version gets traffic only after it proves that it works:

```mermaid
flowchart LR
    build["Build"] --> table["Update<br/>the table"] --> start["Start,<br/>no traffic yet"] --> checks{"3 checks<br/>pass?"}
    checks -- yes --> live(["Gets the traffic"])
    checks -- no --> old(["Old version<br/>keeps running"])
```

You need a Google Cloud project with billing, and `gcloud` (Cloud Shell has it).

```bash
export PROJECT_ID=your-project
WEBHOOK_SECRET=... deploy/setup.sh    # once
deploy/deploy.sh                      # every release
```

In a new project the first run can be refused, because permissions take a few minutes. Run it again.

<details>
<summary>Go back to an older version, change the secret, or remove everything</summary>

Find the last good version and send it the traffic:

```bash
gcloud run revisions list --service payments --project $PROJECT_ID --region me-central1
gcloud run services update-traffic payments --project $PROJECT_ID --region me-central1 \
  --to-revisions REVISION=100
```

To change the webhook secret, run both scripts again with the new value.

To remove everything, database included, delete the project: `gcloud projects delete $PROJECT_ID`

</details>

## Good to know

- `paid` always wins over `failed`. A failed payment can be tried again, but a paid one does not become failed.
- If only a refund has arrived, `amount` is `null`, because a refund does not say how much was paid.
- The same refund under two event ids counts twice, because an event has no refund id.
- A payment has one currency. A refund in another one is added as it is.
- A new type of event gets 200, not 400, because the provider may add types. It is stored and changes no state.
- A request over 100 kB gets 413, and a broken `Content-Type` gets 415.

The rules are in [`src/payment-state.ts`](src/payment-state.ts), and the reasons in [NOTES.md](NOTES.md).
