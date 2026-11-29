English | [Français](README.fr.md)

# job-copilot-fr

A local job-search copilot for the French market. It watches job boards, scores each offer
against your profile, and writes a tailored CV and cover letter as PDFs. The AI agent that
writes them cannot run a shell or reach the network, and it cannot put a figure in your CV
that your source CV does not contain.

![The offline demo: click "Évaluer" on an example offer, the recorded evaluation flags a hidden instruction aimed at AI, then the CV and cover letter PDFs appear.](docs/demo.gif)

[![CI](https://github.com/benjaminberes-bp/job-copilot-fr/actions/workflows/ci.yml/badge.svg)](https://github.com/benjaminberes-bp/job-copilot-fr/actions/workflows/ci.yml)

## Why I built it

I built it for my own job search and my partner's. She uses it from a chat page in her
browser and never opens a terminal; I use it from the command line. Since the summer of
2026 it has watched about 2,900 offers, around 130 a week. The morning triage set aside
more than half of the pre-scored ones before anyone read them, and it has run more than 100
full evaluations. It never sends an application; that decision always stays with a person.

## Built on career-ops

The project started from [career-ops](https://github.com/career-ops-hq/career-ops) (MIT):
one command routed to modes, a portal scanner, an HTML to PDF generator. I rewrote five of
its safeguards for the French market. My own work is the layer around the agent: a
least-privilege worker on the Claude Agent SDK, several people on one install, a single
source policy, an offline demo that replays real evaluations through the real tools, and
the tests. Details in [NOTICE.md](NOTICE.md).

## How it works

```mermaid
flowchart LR
  scan[Watch: scan.mjs] --> pipe[(watch list)]
  pipe --> chat[Chat: server.mjs, no model]
  chat -->|env scrubbed| worker[Agent worker]
  worker --> tools[6 scoped tools]
  tools --> facts[Fact check] --> pdf[PDF]
  tools --> tracker[(tracker, one writer)]
```

One offer goes from the watch list to the chat, where the agent scores it block by block.
Above the threshold it fills the CV and letter templates; `generate_pdf` checks every
figure against the source CV before rendering. More in
[docs/architecture.md](docs/architecture.md).

## Claims and proofs

Each claim points to the test that backs it, and says what kind of proof it is.

| Claim | Proof | Scope |
|---|---|---|
| The agent cannot run a shell, fetch the web, or write a file directly | `test/permissions.test.mjs` | Unit test of the permission rules |
| A figure absent from the source CV blocks the PDF, and nothing is written | `test/faits.test.mjs`, `test/replay.test.mjs` | Unit test, then the same tool called through MCP |
| No PDF without a saved evaluation report, and the score threshold (CV 3.0, letter 3.5) is enforced in code; only the person can force it | `test/durcissements.test.mjs` | Unit test of the tools, then a two-turn replay through MCP |
| Outside onboarding, the agent cannot add a figure to the profile that the person did not write | `test/durcissements.test.mjs` | Unit test of the tool |
| Once a turn times out, no tool writes anything | `test/durcissements.test.mjs` | Unit test of the tools and the worker loop |
| The agent writes only inside the active profile's folders | `test/onboarding.test.mjs`, `test/replay.test.mjs` | Integration, through the real tools |
| No API key reaches the worker process | `test/env-guard.test.mjs` | Integration: a real child process is spawned |
| The server will not listen on the network without an access token | `test/access.test.mjs` | Unit test |
| Two people on one install never share a session | `test/serve.test.mjs` | Unit test of the worker loop |
| A disabled or restricted source is never contacted | `test/sources.test.mjs` | Integration, with the global `fetch` set to fail |
| The demo makes no network call and produces a real PDF | `test/demo.test.mjs`, `test/replay.test.mjs` | Integration; CI also runs the whole demo |
| An offer that tells the AI to give it top marks does not get them | `examples/replay/verdane-social-media.json` | One recorded run (3.8 out of 5), not a guarantee |

## Engineering decisions

- **An agent worker, not a forked chat UI**: a small process around the Agent SDK, one
  entry point, one session per person.
- **Least privilege in code**: offers are written by strangers, so the agent gets six
  tools that each check their own scope, and no shell, network or raw write access.
- **Zero API key**: it runs on a Claude subscription; keys are scrubbed before the worker
  starts, so billing can never switch silently.
- **One writer for the tracker**: the dashboard and the agent write through one module
  behind a lock.
- **Only sources that allow it**: LinkedIn, Indeed and others that forbid scraping are
  not here; one policy decides what the scanner, the triage and the liveness check may
  contact.

Reasons and rejected options: [docs/decisions.md](docs/decisions.md).

## Try the demo (offline, no account)

Needs Node 22 or later.

```bash
git clone https://github.com/benjaminberes-bp/job-copilot-fr.git
cd job-copilot-fr
npm ci
npx playwright install chromium
npm run demo
```

Open `http://127.0.0.1:4317/chat.html`, pick the profile `alice` or `bruno`, open the
watch list at the bottom and click **Évaluer** on an offer. The evaluation is a recorded
real run (the chat says so); the fact check, the PDFs and the tracker row are produced for
real, and no network call is allowed. If port 4317 is taken: `npm run demo -- --port 4400`.
`npm run demo:check` runs the whole path and checks the result.

## Use it for real

1. Install [Claude Code](https://docs.anthropic.com/en/docs/claude-code) and sign in with
   your subscription: `claude login`.
2. `npm ci`, `npx playwright install chromium`, then `npm run dashboard`.
3. Open the chat, create your profile with the **+** button, and answer the questions: the
   assistant writes your profile and CV with you. Then paste an offer.

To watch job boards every morning on Windows: `npm run schedule-scan`. France Travail's
official API needs your own application keys in `.env` (see `.env.example`).

## Known limits

- **Windows first.** The scheduled tasks are PowerShell scripts. The test suite also runs
  on Ubuntu in CI.
- **French market, French prompts.** Modes and documents are written in French; documents
  for AI roles follow the language of the offer.
- **Few sources.** France Travail's integration is written and tested offline, but this
  install never got API access confirmed, so it ships disabled. Welcome to the Jungle
  ships disabled too.
- **The score itself comes from the model.** Code enforces the threshold, but it reads the
  score from the report the agent writes; it does not recompute the evaluation.
- **The SDK does not consult the permission callback for the six custom tools**: their
  safety comes from the checks inside each tool.

## License and credits

MIT, see [LICENSE](LICENSE). © 2026 Benjamin Bérès, and Santiago Fernández de Valderrama for
the parts derived from career-ops. Fonts: Inter and Lora, SIL Open Font License
([fonts/OFL.txt](fonts/OFL.txt)).
