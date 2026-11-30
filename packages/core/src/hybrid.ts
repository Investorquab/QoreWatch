import { TxRaw, TxBody } from "cosmjs-types/cosmos/tx/v1beta1/tx.js";
import { hybridSignBytes, mldsa87, type SignBytesVersion } from "@qorechain/pqc";

/** Type URL of QoreChain's hybrid post-quantum signature extension. */
export const HYBRID_SIG_TYPE_URL = "/qorechain.pqc.v1.PQCHybridSignature";

/** ML-DSA-87 (FIPS-204) sizes, used only to reject obviously malformed inputs early. */
const ML_DSA_87_SIGNATURE_LENGTH = 4627;
const ML_DSA_87_PUBLIC_KEY_LENGTH = 2592;

/** The sign-byte layouts to try, newest first (QoreChain testnet uses v2). */
const VERSIONS: SignBytesVersion[] = ["v2", "v1"];

export type HybridCheck =
  /** The signature verified against the registered key (which version matched is recorded). */
  | { verified: true; algorithmId: number; version: SignBytesVersion }
  /**
   * The signature did not verify against the registered key, or the transaction is not
   * usable for a check. `reason`:
   * - `no_ext`         the transaction carries no hybrid-signature extension;
   * - `no_signature`   the extension has no signature bytes;
   * - `key_mismatch`   the extension embeds a post-quantum key different from the registered one;
   * - `bad_signature`  a signature that does not verify against the registered key under any layout;
   * - `undecodable`    the transaction bytes could not be decoded.
   */
  | { verified: false; reason: "no_ext" | "no_signature" | "key_mismatch" | "bad_signature" | "undecodable" };

interface Ext {
  algorithmId: number;
  signature: Uint8Array;
  /** On chain this is usually empty: the chain uses the account's registered key. */
  publicKey: Uint8Array;
}

/**
 * Decode a PQCHybridSignature extension body (protobuf: field 1 = algorithm_id varint,
 * field 2 = pqc_signature bytes, field 3 = pqc_public_key bytes). Returns undefined on any
 * malformed input. Hand-written so core keeps a single small decode path and no extra codec.
 */
function decodeExt(bytes: Uint8Array): Ext | undefined {
  let i = 0;
  const out: Ext = { algorithmId: 0, signature: new Uint8Array(), publicKey: new Uint8Array() };
  const varint = (): number => {
    let x = 0, shift = 0, byte = 0;
    do {
      if (i >= bytes.length) throw new Error("truncated varint");
      byte = bytes[i++]!;
      x += (byte & 0x7f) * 2 ** shift;
      shift += 7;
    } while (byte & 0x80);
    return x;
  };
  try {
    while (i < bytes.length) {
      const tag = varint();
      const field = tag >> 3;
      const wire = tag & 7;
      if (wire === 0) {
        const v = varint();
        if (field === 1) out.algorithmId = v;
      } else if (wire === 2) {
        const len = varint();
        if (i + len > bytes.length) throw new Error("truncated field");
        const slice = bytes.slice(i, i + len);
        i += len;
        if (field === 2) out.signature = slice;
        else if (field === 3) out.publicKey = slice;
      } else {
        return undefined; // unexpected wire type
      }
    }
  } catch {
    return undefined;
  }
  return out;
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let k = 0; k < a.length; k++) diff |= a[k]! ^ b[k]!;
  return diff === 0;
}

/**
 * Independently verify that a transaction's ML-DSA-87 hybrid signature was produced by the key
 * **registered on chain** to the signer's account — rather than trusting the chain's own
 * `pqc_hybrid_verify` event or the mere presence of the extension (audit lead L-1).
 *
 * It rebuilds the exact bytes the account signed (the transaction body with the signature
 * extension removed, re-encoded, plus the auth-info bytes and chain id, via QoreChain's
 * `hybridSignBytes`) and checks the signature with `mldsa87.verify` against `registeredPubKey`.
 * Both the current (v2) and legacy (v1) sign-byte layouts are tried. Pure: no network, no throw.
 *
 * @param rawTxB64 the raw transaction bytes (base64), as served by CometBFT `/tx` and `/tx_search`.
 * @param registeredPubKey the signer's registered ML-DSA-87 public key (base64 or raw bytes).
 * @param chainId the native chain id, e.g. `qorechain-diana`.
 */
export function verifyHybridSignature(rawTxB64: string, registeredPubKey: string | Uint8Array, chainId: string): HybridCheck {
  let bodyBytesNoExt: Uint8Array;
  let authInfoBytes: Uint8Array;
  let ext: Ext | undefined;
  try {
    const raw = TxRaw.decode(Buffer.from(rawTxB64, "base64"));
    authInfoBytes = raw.authInfoBytes;
    const body = TxBody.decode(raw.bodyBytes);
    const anyExt = [...body.extensionOptions, ...body.nonCriticalExtensionOptions].find((e) => e.typeUrl === HYBRID_SIG_TYPE_URL);
    if (!anyExt) return { verified: false, reason: "no_ext" };
    ext = decodeExt(anyExt.value);
    if (!ext) return { verified: false, reason: "undecodable" };
    // Re-encode the body with the signature extension stripped: this is what the account signed.
    const bodyNoExt = {
      ...body,
      extensionOptions: body.extensionOptions.filter((e) => e.typeUrl !== HYBRID_SIG_TYPE_URL),
      nonCriticalExtensionOptions: body.nonCriticalExtensionOptions.filter((e) => e.typeUrl !== HYBRID_SIG_TYPE_URL),
    };
    bodyBytesNoExt = TxBody.encode(bodyNoExt).finish();
  } catch {
    return { verified: false, reason: "undecodable" };
  }

  const pub = typeof registeredPubKey === "string" ? new Uint8Array(Buffer.from(registeredPubKey, "base64")) : registeredPubKey;
  if (ext.signature.length !== ML_DSA_87_SIGNATURE_LENGTH || pub.length !== ML_DSA_87_PUBLIC_KEY_LENGTH) {
    return { verified: false, reason: "no_signature" };
  }
  // If the transaction embeds a key, it must be the registered one (defence in depth; on chain
  // the field is empty and the registered key is authoritative).
  if (ext.publicKey.length > 0 && !equalBytes(ext.publicKey, pub)) {
    return { verified: false, reason: "key_mismatch" };
  }

  for (const version of VERSIONS) {
    let message: Uint8Array;
    try {
      message = hybridSignBytes(version, chainId, bodyBytesNoExt, authInfoBytes);
    } catch {
      continue;
    }
    if (mldsa87.verify(pub, message, ext.signature)) {
      return { verified: true, algorithmId: ext.algorithmId, version };
    }
  }
  return { verified: false, reason: "bad_signature" };
}
