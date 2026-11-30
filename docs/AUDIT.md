# QoreWatch — post-quantum security FAQ

A short, question-and-answer companion to [`../audit.md`](../audit.md) for judges checking the
Quantum Pass requirements: where QoreWatch touches QoreChain's post-quantum machinery, what each
check protects, which tests cover it, and the limits. Everything here is in the repository and on
testnet (`qorechain-diana`); live transaction hashes are in
[`../private/evidence/final-push-live.md`](../private/evidence/final-push-live.md) (kept out of
git) and summarised below.

---

## On-chain post-quantum check

### Which contract is this, and where?

`QoreWatchAttest`, source at [`../contracts/src/QoreWatchAttest.sol`](../contracts/src/QoreWatchAttest.sol).
Deployed on QoreChain testnet at **`0x146fb0be38c725bd1ebef37c23910c469d2af9ef`**
(`qor1z3hmp03ccujm68477d7z8ygvg6wj4700q38tl4`), block 10,914,851, deploy tx
`0x980b9a09ef6b48ef3ff524e9b620769f52d6d3a7e6ac4e26724f0ae0cfe26e18`. A previous deployment
without the gate, `0x52f29cb4f18ec44acbb997b94c0776e4e35ed273`, is kept for reference only.

It lets an account record, on chain, that it checked its own post-quantum health with QoreWatch:
the score (0–100) and a keccak256 hash of the full report. It holds no funds, has no owner and
nothing to upgrade.

### Does it call a QoreChain PQC precompile? Where, exactly?

Yes. In `attest(...)` it calls **`pqcKeyStatus`** on the `IQorePQC` precompile at
**`0x0000000000000000000000000000000000000a02`** (the constant `PQC_KEY_STATUS`, written in
lowercase because Solidity rejects the mixed-case form as a bad EIP-55 checksum):

```solidity
// contracts/src/QoreWatchAttest.sol
(bool registered, uint8 algorithmId,) = IQorePQC(PQC_KEY_STATUS).pqcKeyStatus(msg.sender);
if (!registered) revert NoPostQuantumKey(msg.sender);
```

The returned `algorithmId` is recorded in the `Attested` event (`pqcAlgorithmId`) for
transparency; on QoreChain a registered key is ML-DSA-87 (FIPS-204).

### What does that check protect?

It makes an attestation provably come from a quantum-ready account. To record one, the sender must
have a **registered post-quantum (ML-DSA-87) key on chain**. A stolen classical (secp256k1) key
alone — the key a quantum computer could one day derive — can never record a health attestation,
because the account behind it has no registered PQC key for the precompile to confirm. The
attestation is always about `msg.sender`, so no one can attest in another account's name.

This is defence in depth on top of the chain's own rule: QoreChain already refuses to admit a
classical-only transaction to a protected account, so a classical-only attacker cannot reach the
contract at all. The contract's gate states the requirement explicitly and records which algorithm
backed each attestation.

### What happens for a classical-only or unregistered account? (proven three ways)

1. **Live accept.** A registered ML-DSA-87 account attested on the deployed contract: attest tx
   `0xffb63ee5f6ae30576586f0c96ee900fa3f87ec255b236602b3bcc3e5fe7a5e6e`, status success, block
   10,915,229, score 100, reportHash `0x5699063e…248896f`.
2. **Live refuse (read-only).** An `eth_call` of `attest(...)` against the deployed contract from
   `0x…dEaD` (no registered key) **reverts with `NoPostQuantumKey`**; the same call from the
   registered deployer `0x994260…7275` passes the gate. This exercises the real `0x…0a02`
   precompile through the live contract without signing or spending anything.
3. **Unit test.** `test_refuses_an_account_without_a_post_quantum_key` in
   [`../contracts/test/QoreWatchAttest.t.sol`](../contracts/test/QoreWatchAttest.t.sol), with the
   precompile mocked (`registered=false`) via `vm.etch` over `0x…0a02`.

### Does the contract also verify the ML-DSA signature itself (`pqcVerify`)?

No, and it does not claim to. The precompile's `pqcKeyStatus` tells the contract whether the sender
has a registered post-quantum key; it does not take a message signature to verify. The sender has
already signed the EVM transaction through QoreX inside an ML-DSA-87-authorised window, so the key
that produced the attestation is the account's own. Binding the *report hash* to a separate
ML-DSA-87 message signature with `pqcVerify` is noted as possible future work (step 3b #7), pending
a confirmed way for QoreX to produce such a message signature and the precompile's input format.

---

## Post-quantum signatures the bot relies on

### How does QoreWatch know a linked address is really yours?

Linking takes one tiny transaction, signed in QoreX with your post-quantum key, carrying a one-time
code. The bot accepts the link only when:

- the transaction is **hybrid-signed** (carries QoreChain's `PQCHybridSignature` extension, or a
  verified `pqc_hybrid_verify` event) — a classical-only link is refused with `not_hybrid`
  ([`../packages/core/src/tx.ts`](../packages/core/src/tx.ts), `hybridSigned`);
- the transaction **succeeded** (a failed tx is refused, `failed_tx`);
- the **signer** is resolved from the key that signed (the ante handler's `acc_seq`, or the EVM
  sender), never from `fee_payer` — the fix for finding **F-8**, so a fee grant cannot make the
  bot link the granter's address;
- the address was **claimed on the link page before signing**, binding the code to one address so a
  copied, still-pending code links nobody (finding **F-1**);
- the **ML-DSA-87 signature is independently verified against the signer's registered key**
  (lead **L-1**): rather than trusting the chain's `pqc_hybrid_verify` event, the bot rebuilds the
  exact signed bytes with `@qorechain/pqc` (`hybridSignBytes`) and checks them with `mldsa87.verify`
  against the key from `/qorechain/pqc/v1/account/{signer}`
  ([`../packages/core/src/hybrid.ts`](../packages/core/src/hybrid.ts)). A signature that does not
  match the registered key is refused (`sig_unverified`); if the check cannot run, the chain's own
  verification still stands.

### How does QoreWatch trust a QoreX `@handle`?

A handle is used only after **both** signatures on its registry record verify: the owner's
secp256k1 signature over `(handle, address)` and the registry's Ed25519 signature
([`../packages/core/src/handles.ts`](../packages/core/src/handles.ts)), mirroring QoreX 0.4.3. A
forged record is refused.

### Which tests cover each of these?

| Check | Test |
| --- | --- |
| On-chain PQC gate accepts a registered key | `test_attest_records_latest_and_emits`, `testFuzz_any_valid_score_is_recorded` (Foundry) |
| On-chain PQC gate refuses no key | `test_refuses_an_account_without_a_post_quantum_key` (Foundry) |
| Attestation is always about the sender | `test_attestation_is_always_about_the_sender` (Foundry) |
| Score/report/value guards | `test_rejects_scores_above_100`, `test_rejects_an_empty_report`, `test_rejects_money` (Foundry) |
| Hybrid-only linking | `not_hybrid` / `failed_tx` cases in `apps/bot/test/bot.test.ts` |
| Independent ML-DSA-87 signature verification (L-1) | `packages/core/test/hybrid.test.ts` (real tx verifies; wrong key / wrong chain / tampered body fail) + the `sig_unverified` and verified-message cases in `apps/bot/test/bot.test.ts` |
| Fee-grant signer confusion (F-8) | `apps/bot/test/security/feegrant-link.test.ts` |
| Copied link code (F-1) | `packages/core/test/store.test.ts`, `packages/core/test/watcher.test.ts` |
| Copied attest code (F-10) | `apps/bot/test/security/attest-frontrun.test.ts` |
| Handle double-signature verification | `verifies a real record…`, `refuses lies` in `apps/bot/test/bot.test.ts` |

Totals: **181 automated tests** (62 core, 100 bot, 8 web, 8 Foundry, 3 MCP), plus 30 live testnet
steps and 6 pages with the real QoreX extension. Re-run with `pnpm check`.

---

## The audit findings

### What did the internal audit find?

Two attacker-minded passes found ten issues (F-1…F-10); all are fixed, with a regression test each.
None let anyone move funds, read anything private, or silence a critical alert. Full detail and
commit hashes are in [`../audit.md`](../audit.md).

| | Severity | What was wrong | Fixed in |
| --- | --- | --- | --- |
| **F-1** | Medium | A pending link code could be copied into another account's transaction | `3455d9d` |
| **F-2** | Medium (availability) | Caddy could not start after setup (root-owned access log) | `d0c27ee` |
| **F-3** | Low | The QoreX test harness could pass silently on a failed step | `1c7cc84` |
| **F-4** | Low | Slight bias in link-code characters (`byte % 31`) | `3455d9d` |
| **F-5** | Low | A busy port crashed the bot after logging "listening" | `73cead9` |
| **F-6** | Low | False "classical-only signature" warning on key registration | `8138100` |
| **F-7** | High (shared servers) | Setup could disturb other apps on a shared server | `c08df1a` |
| **F-8** | High | A fee allowance let its grantee link the granter's address as theirs | `336d06a`, `ef98303` |
| **F-9** | Medium | A group member could take the group's wallet link | `ab065c2` |
| **F-10** | Medium | An attest code could be used first from another account | `95eb620` |

A third pass (this final push) re-audited the new PQC-gated contract, the governance alert changes
and the MCP server, and worked the open leads L-1…L-4; see the "Third pass" section of
[`../audit.md`](../audit.md).

---

## Limits (stated plainly)

- **Not a third-party audit,** and testnet only.
- **The contract gates on key *registration*, not possession proof.** The `pqcKeyStatus` precompile
  does not expose the proof-of-possession flag (it is REST-only, and enforced by the chain at
  registration); the contract therefore requires `registered == true`. Proof of possession shows in
  `/check` as an informational finding, not an on-chain gate.
- **L-1 (closed):** the bot no longer relies only on the chain's `pqc_hybrid_verify` event. It
  independently verifies a link's ML-DSA-87 signature against the signer's **registered** key with
  `@qorechain/pqc` (`verifyHybridSignature`, `packages/core/src/hybrid.ts`), and refuses a link
  whose signature does not match (`sig_unverified`). Verified against a real testnet transaction and
  negative cases in `packages/core/test/hybrid.test.ts`.
- **L-2 (fixed this pass):** `ship.sh` no longer writes the bot settings to a fixed `/tmp` name; it
  uses a fresh `mktemp -d` directory (mode 0700) under `umask 077`, and `server-release.sh` removes
  it after installing the root-only `bot.env`.
- **L-3:** the API's rate limit trusts `X-Forwarded-For`; Caddy replaces that header, so only a
  process on the same machine could forge it.
- **L-4:** `/api/attest/:code` lists the chat's linked accounts to whoever holds the short-lived
  code (useless to anyone else after F-10 binds the code to a linked account).
- **What never reaches a block is invisible.** QoreChain refuses some transactions at the door; that
  refusal is the protection working, but no bot can report it.

## Reproduce

```bash
pnpm install --frozen-lockfile
pnpm check                                                   # lint, types, every test (Foundry included), build
pnpm --filter @qorewatch/contracts exec forge test -vvv      # the on-chain PQC gate tests
pnpm --filter @qorewatch/bot exec vitest run test/security   # the audit's exploits, now regressions
```
