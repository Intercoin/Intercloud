/**
 * Intercloud — Push-based post-blockchain Layer 1
 *
 * A decentralized infrastructure where:
 *   - Activities are isolated state machines with append-only hash-chained logs
 *   - Actions are signed transactions using OCP-compatible crypto (ES256, ML-DSA, SPHINCS+)
 *   - Communication is event-only (no cross-state reads)
 *   - Consensus is via chilling-effect attestation (proof of corruption on equivocation)
 *   - Privacy: watchers see only hashes, never plaintext
 *
 * Crypto-agile:
 *   - ES256 (P-256 ECDSA) — default, widely supported
 *   - ML-DSA-65 (FIPS 204) — post-quantum lattice-based
 *   - SPHINCS+-SHA2-128f — post-quantum hash-based (stateless)
 *   - AES-256-GCM — symmetric encryption for payloads
 */

import Hash from './Hash.js';
import Crypto from './Crypto.js';
import { Action } from './Action.js';
import { Activity } from './Activity.js';
import Rules from './Rules.js';
import Runtime from './Runtime.js';

// Namespace object for Inter.* access pattern
const Inter = {
  Hash,
  Crypto,
  Action,
  Activity,
  Rules,
  Runtime,

  // Convenience re-exports
  hash: Hash.hash,
  canonicalize: Hash.canonicalize,

  // Version
  VERSION: '0.1.0'
};

export {
  Hash,
  Crypto,
  Action,
  Activity,
  Rules,
  Runtime,
  Inter
};

export default Inter;
