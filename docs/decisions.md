# Engineering decisions

Five choices that shaped the project, each with what was rejected and why.

## 1. An agent worker on the Claude Agent SDK, not a forked chat UI

The first plan (June 2026) was to fork an open-source web UI for Claude Code and use it as
the chat. It was dropped: the fork brought a whole application to maintain, and it ran the
agent with the same rights as a developer at a terminal. Instead, `worker.mjs` is a small
persistent process that calls the Agent SDK with one entry point, `runJob()`
(`worker/run-job.mjs`), and keeps one session per profile so a follow-up ("make the letter
shorter") resumes the right conversation.

## 2. Least privilege, enforced in code

The agent reads job offers written by strangers, so it must assume some of them try to
steer it. It has no shell, no network, no web fetch and no raw write
(`worker/permissions.mjs`). Reads are limited to the project and never reach `.env`,
`.git` or `.claude`. The only way to write is through six custom tools
(`worker/tools.mjs`): PDF, report, tracker append and update, profile files, offer
signals. Each tool checks its own scope (the active profile's folders), and `generate_pdf`
runs the fact check before rendering: a figure absent from the source CV blocks the PDF.

## 3. Zero API key

Everything runs on a Claude subscription. If an API key sits in the environment, the SDK
would silently switch to per-token billing. So the environment is scrubbed of API keys
before the worker process is spawned, and checked again before the SDK starts
(`worker/env-guard.mjs`). The server itself (`server.mjs`) never calls a model.

## 4. One writer for the tracker

The dashboard and the agent can both change a person's tracker at the same time. All
writes go through `tracker-writer.mjs`, behind a cross-process lock file and an atomic
rename, so a dashboard edit and an agent write cannot erase each other.

## 5. Only sources that allow it, and a demo that needs none

LinkedIn, Indeed, APEC, HelloWork and JobTeaser forbid automated collection or put it
behind an account. They are not part of this repository. What ships: France Travail's
official API, a public job board (Team.is), Welcome to the Jungle disabled by default, and
offline example offers. One policy decides, for the scanner, the triage and the liveness
check, which source may be contacted (`sources.mjs`); a restricted host is never fetched
by generic code.

The demo follows the same rule: it replays one recorded evaluation per example offer
instead of calling a model, and runs every tool for real (`worker/replay.mjs`), with any
network call refused (`scripts/offline-guard.mjs`).
