# Architecture

```mermaid
flowchart LR
  subgraph Watch["Morning watch (no model)"]
    S[scan.mjs] --> P[providers/*.mjs]
    P --> PL[(profils/&lt;slug&gt;/pipeline.tsv)]
    L[liveness.mjs] --> PL
  end
  subgraph Policy["Source policy"]
    SRC[sources.mjs]
  end
  S -.-> SRC
  L -.-> SRC
  T[triage.mjs] -.-> SRC
  PL --> T

  subgraph App["Dashboard and chat"]
    SV[server.mjs<br/>no model] -->|spawn, env scrubbed| W[worker.mjs]
  end
  PL --> SV
  W --> RJ[worker/run-job.mjs<br/>runJob]
  RJ -->|live| SDK[Claude Agent SDK<br/>subscription]
  RJ -->|demo| RP[worker/replay.mjs<br/>recorded evaluation]
  SDK --> MCP[worker/tools.mjs<br/>6 jfa tools]
  RP -->|real MCP client| MCP
  MCP --> F[faits.mjs<br/>fact check]
  F --> PDF[generate-pdf.mjs<br/>Chromium]
  MCP --> TW[tracker-writer.mjs<br/>single writer, lock]
  TW --> TR[(profils/&lt;slug&gt;/tracker.tsv)]
```

## The path of one offer

1. **Watch.** `scan.mjs` asks every active source for offers matching the profile's target
   roles, and appends new ones to that profile's `pipeline.tsv`. `liveness.mjs` marks
   offers that have closed. `triage.mjs` pre-scores the rest (a deterministic title filter,
   then a model call on the subscription).
2. **Evaluate.** In the chat, the person pastes an offer or clicks one from the watch list.
   `server.mjs` passes it to the worker, which calls `runJob()`. The agent reads the
   profile, scores the offer block by block, and checks its legitimacy.
3. **Write.** Above the score threshold, the agent fills the CV and letter templates and
   calls `generate_pdf`. The tool checks every figure against the source CV before
   rendering, then the PDF is written to `output/<slug>/`. The application is added to the
   tracker through `append_candidature`.
4. **Follow up.** The dashboard reads the tracker, shows metrics and follow-up reminders.

## Where the boundaries are

| Boundary | Enforced by | Test |
|---|---|---|
| Agent cannot run a shell, fetch the web or write files directly | `worker/permissions.mjs` | `test/permissions.test.mjs` |
| Agent writes only inside the active profile's folders | `worker/tools.mjs` | `test/onboarding.test.mjs`, `test/replay.test.mjs` |
| A figure missing from the source CV blocks the PDF | `faits.mjs`, called by `generate_pdf` | `test/faits.test.mjs`, `test/replay.test.mjs` |
| No API key reaches the worker | `worker/env-guard.mjs`, `server.mjs` | `test/env-guard.test.mjs` |
| Server refuses to leave the loopback without a token | `access.mjs` | `test/access.test.mjs` |
| A disabled or restricted source is never contacted | `sources.mjs` | `test/sources.test.mjs` |
| The demo makes no network call | `scripts/offline-guard.mjs` | `test/demo.test.mjs` |

## Known limits

- The SDK does not consult the permission callback for the six custom tools: they are
  allowed by name. Their safety comes from the checks inside each tool, not from the
  permission layer.
- `generate_pdf` checks facts, not the score: the "only above the threshold" rule lives in
  the agent's instructions, not in code.
- `save_profile` stays available during an application, so the agent could in principle
  rewrite the source that the fact check reads. It is meant for onboarding only.
