# Security

## What this tool protects against

This is a local tool. It handles CVs, application history and job offers written by
strangers. The main risks it is built against:

- **A job offer that tries to steer the agent** (prompt injection). The agent has no
  shell, no network and no raw write, and treats offer text and uploaded files as data.
  One of the example offers carries such an attempt; the recorded evaluation shows the
  agent flagging it and scoring the offer on its merits.
- **A made-up figure in a CV.** `generate_pdf` refuses to render a document stating a
  number that is not in the source CV.
- **One person's data reaching another.** Each profile has its own folders; the tools and
  the server check the active profile.
- **The dashboard exposed on a network.** The server listens on the loopback by default and
  requires a token on data routes otherwise.
- **Per-token billing by accident.** API keys are scrubbed from the worker's environment.

Where each one is tested: see the table in [docs/architecture.md](docs/architecture.md).
Known limits are listed there too.

## Reporting a problem

Please use GitHub's private vulnerability reporting (the "Security" tab of this
repository, "Report a vulnerability") rather than a public issue.
