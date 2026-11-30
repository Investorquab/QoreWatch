# How AI was used to build QoreWatch

QoreWatch was built by one developer working with **Claude** (for planning, research and
supervision) and **Claude Code** (Anthropic's coding agent, for building). This file says
plainly who did what, how the AI's work was checked, and where it got things wrong, so
judges and users can weigh it. Everything here is checkable against the git history, the
tests, [`audit.md`](audit.md) and `private/evidence/`.

Live: **https://qorewatch.185-7-81-139.sslip.io/** · Bot: **https://t.me/qorewatchbot**

## The tools and skills

- **Claude** — planning, feature research, reviewing Claude Code's work (a GO / FIX verdict
  at each milestone), and writing-review.
- **Claude Code** — the building: the core library, the bot, the web pages, the contract,
  the deploy kit, the MCP server, the tests and the docs.
- **Reusable skills the work ran under:**
  - **Repo standards** — the developer's rules for a serious repo (small commits, nothing
    private in git, `pnpm check` before every commit, evidence for every claim, the doc set).
    Followed throughout; see the commit history and this file.
  - **Attack-audit** — the adversarial security pass that produced [`audit.md`](audit.md)
    (findings F-1 to F-10, each with a fix commit and a regression test or live step).
  - **Taste design kit** — the landing page and signing pages were built against its layout,
    copy and accessibility checks, run at 1440/1024/820/768/390 px.
  - **Hackathon workflow** — structured the build: research and feasibility first, then
    milestones, tests, live runs, audit, docs, submission.
  - **Video tooling** — the 3-minute demo brief and capture list (`private/video.md`).

## The workflow

Each piece of work went: **plan → research and testnet spikes → build to a milestone →
tests → live testnet run → attack audit → a supervisor review (GO / FIX) → docs**, with
`pnpm check` (lint, types, every test, production build) green before every commit.

Real examples from this repo:

- **Research/spike before building.** Every proposed feature was checked against the live
  chain and QoreX 0.4.3 first; results shaped the design (which events QoreChain indexes,
  that failed transactions drop their events, what QoreX will and won't sign from a web page).
  In the final push the same rule applied: before adding an on-chain PQC gate, the precompile's
  real ABI was read from `@qorechain/evm` — which changed the design (see "mistakes", below).
- **Milestone → tests → live.** The health check and explanations were written with tests
  against **recorded real testnet transactions**, then confirmed against live accounts.
- **Audit as its own pass.** The linking flow, pages and server were attacked after they
  worked; findings F-1 to F-10 each became a fix commit plus a test or a live step
  (for example the copied-link-code race F-1, fixed in `3455d9d` and re-tested live).
- **Supervisor review.** Work was reviewed before it was accepted; several issues were caught
  this way (listed under "mistakes the review caught").

## What the AI did, and what the developer decided

**The developer decided and owns:** the product and its feature list; that feasibility is
proven on the live testnet before building; the name and the @qorewatchbot account; the ten
repo rules; hosting on their own VPS; the funding of test accounts; and **every push, every
wallet transaction and every change to the server** — each approved explicitly, one at a time.

**Claude Code did, under those rules:**

- **Core library** (`packages/core`) — chain readers, a decoder for every QoreChain message
  type, plain-language explanations and the health check; tested against recorded real txs.
- **Bot** (`apps/bot`) — storage, 22 commands, the watcher, detectors, scheduled jobs, share
  cards and the HTTP server; tested against stand-ins for the Telegram API and the chain.
- **Pages and contract** — the link, check, tx, fix and attest pages, and `QoreWatchAttest`
  with Foundry tests; deployed to testnet from a fresh account.
- **Deploy kit** (`deploy/`) — systemd units, the Caddy site and release scripts; tested on a
  fresh Ubuntu 24.04 server and on a copy of the shared server (install, a real alert, a
  broken release rolled back, a reboot, a restore, an upgrade).
- **The final push (competition week), after the developer lifted the deploy-only rule:**
  - **Governance-alert polish** (`f424424`, `6a2e9c3`) — summaries no longer cut mid-word,
    deadlines shown in each chat's own time zone, no duplicate "new + ends-soon", and one-tap
    "mute governance" / "only results" controls; regression tests for each.
  - **On-chain PQC gate** (`444cb27`) — `QoreWatchAttest` now calls the PQC key-status
    precompile (`0x…0a02`) and refuses an attestation from an account with no registered
    ML-DSA-87 key; Foundry tests mock the precompile (accepted and refused).
  - **MCP server** (`6444512`, `apps/mcp`) — a read-only Model Context Protocol server so
    *other people's* AI assistants can use QoreWatch's own tools (`check_address`,
    `recent_activity`, `explain_tx`) over the same `packages/core` readers; unit-tested and
    verified live.
  - **Kept the site up** — diagnosed and fixed a live TLS outage (another team's deploy had
    dropped QoreWatch's one line from the shared Caddyfile), with a graceful reload; every
    server command shown and approved first, nothing touching the other site.

## How the AI's output was checked

- **Tests — 181 in all, green before every commit:** `packages/core` 62, `apps/bot` 100,
  `apps/web` 8, `contracts` (Foundry) 8, `apps/mcp` 3. `pnpm check` runs lint, types, all of
  them and the production build.
- **Live testnet:** every alert was run against the real testnet with funded test accounts,
  and the real QoreX extension was driven through every page. The audit cites numbered live
  steps through step 27.
- **Audit:** two adversarial passes to date, findings **F-1 to F-10**, each mapped to a fix
  commit and a regression test or a live step ([`audit.md`](audit.md)); a third pass is planned
  for the final push. The audit keeps the failures, not only the passes.
- **Mistakes the review and the checks caught** (all confirmable in this repo / this session):
  - **An on-chain assumption that was wrong.** The plan said to require `possessionProven == true`
    on chain. Reading the precompile's real ABI showed `pqcKeyStatus` returns only
    `(registered, algorithmId, pubkey)` — no possession flag on chain. The gate was corrected
    to `registered` (QoreChain's scheme is ML-DSA-87) and the limitation written down, rather
    than shipping a check of a field that does not exist.
  - **A broken bundle, caught by a smoke test.** The first MCP build omitted the `createRequire`
    shim the bot's bundler uses, so a CJS dependency (`cosmjs → ws`) crashed at startup. The
    stdio smoke test caught it before commit; fixed by mirroring the bot's banner.
  - **A test that didn't type-check.** A test asserted on `Tool.description.length` without
    allowing it to be optional; `tsc` flagged it (TS18048) and it was fixed before commit.
  - **Formatting and a test-mock error, caught by `pnpm check` / `forge`.** The contract's
    Solidity didn't match `forge fmt`, and a first attempt used an ambiguous `vm.mockCall`
    overload; both failed the checks and were fixed (`forge fmt`; switched to `vm.etch` mocks).
  - Earlier in the build, the audit itself caught real bugs the AI had written (F-1 to F-10),
    including taking the fee *granter* as the signer (F-8) and a group member being able to
    claim a group's link code (F-9).

  (Examples of AI mistakes from *other* projects are deliberately left out here, because this
  file only states what can be confirmed in this repository.)

## The safety rules the AI worked under

- **No secrets read or printed.** `.claude/settings.local.json` denies reading any `.env`
  (and the token file); the bot's real Telegram token was never seen (tests use a local
  stand-in). The fresh testnet deployer's mnemonic was **generated straight into
  `contracts/.env` by a script and never printed, echoed or logged**, not even partly; only
  its public `qor1…`/`0x…` addresses were shown.
- **Ask before anything outward.** The same settings file makes `git push`, `ssh`, `scp`,
  deploy scripts, `cast send` and `forge script` *ask* first; the developer approved each push,
  wallet transaction and server command, one at a time. The site fix above was applied only
  after an explicit yes, with a backup and a rollback ready.
- **Testnet only.** Deploy accounts are testnet-only and must never hold real funds.

## What the AI did not do, or couldn't

- It held **no keys of value**; every deploy/test account is testnet-only.
- It **never saw the bot's real Telegram token** or any mnemonic's words.
- In the original build it did **not** connect to the VPS or push to GitHub (a deploy-only
  handoff). In the competition-week phase it does both, but only with per-action approval.
- It **could not enforce proof-of-possession on chain** for attestations: the precompile does
  not expose that flag (the chain enforces it at key registration). This is stated plainly
  rather than papered over.

## The numbers

- **70 commits** on `main` (4 in the competition-week final push so far), each small and
  `pnpm check`-green.
- **181 automated tests** across five workspaces (counts above), plus live testnet runs.
- **10 audit findings** (F-1 to F-10), all fixed, each with a commit and a test or live step.
- **5 workspaces:** `packages/core`, `apps/bot`, `apps/web`, `apps/mcp`, `contracts`.
- **Time** is not tracked to the hour, so no figure is invented here; the build spanned the
  lead-up and the competition week.

## The MCP server (step 3b)

`apps/mcp` is a small, read-only [Model Context Protocol](https://modelcontextprotocol.io)
server. It gives *any* MCP client — another person's Claude Desktop or Claude Code — three of
QoreWatch's own tools over QoreChain: `check_address` (a post-quantum health check),
`recent_activity` (recent transactions, explained) and `explain_tx` (one transaction with risk
flags). It runs on the same `packages/core` readers as the bot, holds no keys and never writes.
So the AI work here is not only *how QoreWatch was built* — QoreWatch now hands its own tooling
to other AI assistants. See [`apps/mcp/README.md`](apps/mcp/README.md).
