/**
 * Telling app-initiated tool calls apart from model-initiated ones.
 *
 * MCP Apps has an open gap here (modelcontextprotocol/ext-apps#746): a
 * `tools/call` arriving from a widget and one the model decided to make are
 * indistinguishable at the server. That matters as soon as a tool trusts its
 * arguments — a costing tool given numbers the user typed is doing arithmetic,
 * the same tool given numbers the model produced is laundering a guess.
 *
 * The approach: the server mints a short-lived secret when it serves the app
 * resource, and the widget echoes it back on every call. The model never sees
 * the resource body, so it cannot produce the secret.
 *
 * ## What this is not
 *
 * Not an authorisation mechanism, and not proof a human typed anything. It
 * distinguishes *code paths*, not identities. Specifically:
 *
 * - If a host copies the resource text into model context, the model can read
 *   the secret. Nothing here prevents that; it is the host's contract to keep.
 * - A compromised widget can send whatever it likes. This assumes the widget
 *   is the code you shipped.
 * - Treat it as the difference between "typed into my form" and "produced by
 *   a language model", which is exactly the distinction #746 asks for.
 */

import { randomBytes, timingSafeEqual } from 'node:crypto'

/** Where the token rides. `_meta` keeps it out of the tool's input schema. */
export const ATTESTATION_KEY = 'io.platecost/app-attestation'

export interface AttestationOptions {
  /** How long a minted token stays valid. Default 30 minutes. */
  ttlMs?: number
  /** Injected for tests. Default `Date.now`. */
  now?: () => number
}

export interface VerifyResult {
  /** True only for a token this store minted, unexpired. */
  fromApp: boolean
  /** Why not, when `fromApp` is false. */
  reason?: 'missing' | 'unknown' | 'expired' | 'malformed'
}

/**
 * Mints and verifies attestation tokens.
 *
 * In-process and per-server-instance, which is right for a stdio server
 * serving one client. A multi-replica HTTP deployment needs shared storage or
 * a signed (rather than stored) token — the interface is the same, so that is
 * a swap, not a rewrite.
 */
export class AttestationStore {
  readonly #issued = new Map<string, number>()
  readonly #ttlMs: number
  readonly #now: () => number

  constructor({ ttlMs = 30 * 60_000, now = Date.now }: AttestationOptions = {}) {
    this.#ttlMs = ttlMs
    this.#now = now
  }

  /** Mint a token to embed in the app resource. */
  issue(): string {
    this.#sweep()
    const token = randomBytes(32).toString('base64url')
    this.#issued.set(token, this.#now() + this.#ttlMs)
    return token
  }

  verify(meta: unknown): VerifyResult {
    const raw = (meta as Record<string, unknown> | undefined)?.[ATTESTATION_KEY]
    if (raw === undefined) return { fromApp: false, reason: 'missing' }
    if (typeof raw !== 'string' || raw.length === 0) {
      return { fromApp: false, reason: 'malformed' }
    }

    // Constant-time compare against each candidate. The set is small (one
    // widget, one session); a plain Map.get would leak token contents through
    // timing, and this costs nothing at this size.
    let expiry: number | undefined
    const offered = Buffer.from(raw)
    for (const [token, exp] of this.#issued) {
      const known = Buffer.from(token)
      if (known.length === offered.length && timingSafeEqual(known, offered)) {
        expiry = exp
        break
      }
    }
    if (expiry === undefined) return { fromApp: false, reason: 'unknown' }
    if (expiry <= this.#now()) {
      this.#issued.delete(raw)
      return { fromApp: false, reason: 'expired' }
    }
    return { fromApp: true }
  }

  /** Invalidate everything — call on teardown. */
  clear(): void {
    this.#issued.clear()
  }

  get size(): number {
    this.#sweep()
    return this.#issued.size
  }

  #sweep(): void {
    const now = this.#now()
    for (const [token, exp] of this.#issued) if (exp <= now) this.#issued.delete(token)
  }
}

/** Build the `_meta` a widget should send. Used by the browser bundle. */
export function attestationMeta(token: string): Record<string, string> {
  return { [ATTESTATION_KEY]: token }
}
