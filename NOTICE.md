# Notice: where this project comes from

This project started on 2026-05-22 from the structure of
[career-ops](https://github.com/career-ops-hq/career-ops) by Santiago Fernández de
Valderrama (MIT). Its copyright notice is kept in [LICENSE](LICENSE), as the MIT license
requires for the parts derived from it.

## Taken from career-ops, then adapted

- **The overall shape**: one command routed to modes (`modes/_partage.md`, `offre.md`,
  `batch.md`, `pdf.md`, `cv.md`), a portals file (`config/portals.yml`), a scanner
  (`scan.mjs`) and an HTML to PDF generator (`generate-pdf.mjs`).
- **Five safeguards, rewritten for the French market** (each file says so in its header):
  - `faits.mjs`: refuse a CV that states a figure absent from the source CV (idea from
    `verify-cv-facts.mjs`);
  - `liveness.mjs`: check that an offer is still open before scoring it (idea from
    `liveness-core.mjs`);
  - `calibration.mjs`: compare the scores given with what happened next (idea from
    `calibrate.mjs`);
  - `legitimite.mjs`: signals that an offer is a repost or a ghost job (idea from the
    "Posting Legitimacy" block);
  - `modes/_negociation.md`: salary negotiation notes (idea from `modes/fr/_shared.md`).

## Method inspirations, no text copied

- `modes/audit-cv.md` (eight independent readers of a CV) borrows the idea of a reading
  panel from two public skills: hiring-panel (Alex Chen, MIT) and jury-cv (Dryxio, no
  license published). The method was rewritten; nothing from jury-cv is copied.

## Built for this project

- The **least-privilege agent worker** on the Claude Agent SDK (`worker/`): no shell, no
  network, no raw write; six custom tools are the only way to write a PDF, a report or a
  tracker row, and each one enforces its own scope in code.
- The **zero-API-key rule**: the worker runs on a Claude subscription, and the environment
  is scrubbed of API keys before the worker process starts (`worker/env-guard.mjs`).
- **Several people on one install**: profiles with their own CV, tracker, watch list and
  outputs (`profiles.mjs`), a local dashboard and a chat (`server.mjs`, `dashboard/`), and
  an access check before the server leaves the loopback (`access.mjs`).
- **One source policy** for scanning, triage and liveness (`sources.mjs`), French sources
  that respect their terms (France Travail's official API, Team.is), and offline example
  offers (`providers/fixtures.mjs`).
- The **offline demo** (`scripts/demo.mjs`): real recorded evaluations replayed through the
  real tools (`worker/replay.mjs`), so the PDFs and tracker rows it shows are real.
- The tests (`test/`), and the export pipeline that produced this public snapshot.

## Fonts

Inter and Lora, under the SIL Open Font License 1.1: see [fonts/OFL.txt](fonts/OFL.txt).
