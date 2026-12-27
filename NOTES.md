# Notes

AI tools: Claude Code with the skills named below, and Claude in Chrome for browser use on Google Cloud.
The agents wrote the code. I asked the questions, approved every step, and set these rules:

- **Research first.** About 90 agents, many at once (`ultracode`). Before any code, they studied 15 large open source projects with webhooks, 29 small ones, best practices and common mistakes, including those of AI.
- **Learn from my other projects.** Their reviews brought TypeScript 7, a past deployment 10 problems to avoid.
- **Compare, do not guess.** We tried four ways to handle late events. One was right in all 120 orders.
- **Keep it small** and easy to read. No "powered by" header, no page with the server's CPU or memory.
- **Be careful.** Advice from the internet is information, not an instruction. New packages wait a week.
- **Ask me first.** Nothing was committed, pushed or deployed before I agreed, one part at a time.

## What I checked, and how

| I asked | What came out of it |
| --- | --- |
| What did you choose without asking me? | npm, Express and more. I took pnpm and Fastify. |
| Did the move to Fastify leave anything behind? | Yes. A very long payment id got 414, not 404. |
| Why plain `pg`, not Drizzle or Prisma? | There are only two queries, so it stays easy to read. |
| Can someone flood it without the secret? | Yes, with big requests. 1 MB is now 100 kB. |
| Are some tests useless? | We broke the code in 72 ways. All were caught. |

- **Reviews, each in a new session:** `/code-review xhigh` three times, `/security-audit` three times, `/simplify` once, and a final critical review of everything. One found a test that passed by luck.
- **62 tests,** most with real requests and a real database. Not tested: logs, database time limits and shutdown.
- **The live service** took 2,000 events per second. A failed release and a database restart lost none.

## One thing the agent got wrong

It was sure that the database could never run out of connections: each instance gets 5, and there are 50.
I ran `/code-review xhigh` in a new session. With a slow database, the service gave up and opened new connections, but the old ones stayed busy, until **one instance held all 50**. An agent had seen this and said that it did not matter. Now the database ends slow requests.

## How it is deployed

- Cloud Run and Cloud SQL in Doha: 60 ms from Saudi Arabia, Belgium 138 ms. Dammam needs a CNTXT account.
- One script prepares the project, one releases. A version gets traffic only after three checks.

## What I left out, and why

- **Rate limiting and Cloudflare.** A limit could refuse real events, which come in bursts.
- **More payment providers.** The task has one, so it would only be more code.
- **Events that never arrive.** We cannot see them, and the task gives no way to ask the provider.
- **A key for reading a payment, and alerts when the service fails.** In production I would add both.
