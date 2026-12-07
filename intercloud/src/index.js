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
import Policy from './Policy.js';
import { Cloud } from './Cloud.js';
import { Watcher, WatcherRegistry } from './Watcher.js';
import { MemoryStore, FileStore, DistributedStore, ActivityStore, ErasureCoder } from './Storage.js';
import {
  CapabilityBuilder,
  CapabilityVerifier,
  CapabilityStore,
  capability,
  createRootCapability,
  delegate,
  toToken,
  fromToken
} from './Capability.js';
import { Coin, CoinRegistry } from './Coin.js';
import { RateLimit, Rail, RailNetwork } from './Rail.js';
// New modules for theorems
import { FinalityTracker, Colour, supermajorityOverlap, minSwarmSize } from './Finality.js';
import { FeeManager } from './Fee.js';
import { VRF, Swarm, EpochManager, MIN_SWARM_SIZE, DEFAULT_EPOCH_DURATION } from './Epoch.js';
import { KnowledgeTracker, ChainValidator, EclipseDetector } from './KnowledgeChain.js';

// Namespace object for Inter.* access pattern
const Inter = {
  Hash,
  Crypto,
  Action,
  Activity,
  Rules,
  Runtime,
  Policy,
  Cloud,
  Watcher,
  WatcherRegistry,
  // Storage
  MemoryStore,
  FileStore,
  DistributedStore,
  ActivityStore,
  ErasureCoder,
  // Capability
  CapabilityBuilder,
  CapabilityVerifier,
  CapabilityStore,
  capability,
  createRootCapability,
  delegate,
  toToken,
  fromToken,
  // Economics
  Coin,
  CoinRegistry,
  // Rails
  RateLimit,
  Rail,
  RailNetwork,
  // Finality (Green/Yellow/Red states)
  FinalityTracker,
  Colour,
  supermajorityOverlap,
  minSwarmSize,
  // Fees (conflict-safe)
  FeeManager,
  // Epochs and Swarms (VRF-based assignment)
  VRF,
  Swarm,
  EpochManager,
  MIN_SWARM_SIZE,
  DEFAULT_EPOCH_DURATION,
  // Knowledge Chains (Lamport-clock provenance)
  KnowledgeTracker,
  ChainValidator,
  EclipseDetector,

  // CLI
  CLI: null,  // Lazy-loaded to avoid fs dependency in browser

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
  Policy,
  Cloud,
  Watcher,
  WatcherRegistry,
  // Storage
  MemoryStore,
  FileStore,
  DistributedStore,
  ActivityStore,
  ErasureCoder,
  // Capability
  CapabilityBuilder,
  CapabilityVerifier,
  CapabilityStore,
  capability,
  createRootCapability,
  delegate,
  toToken,
  fromToken,
  // Economics
  Coin,
  CoinRegistry,
  // Rails
  RateLimit,
  Rail,
  RailNetwork,
  // Finality
  FinalityTracker,
  Colour,
  supermajorityOverlap,
  minSwarmSize,
  // Fees
  FeeManager,
  // Epochs and Swarms
  VRF,
  Swarm,
  EpochManager,
  MIN_SWARM_SIZE,
  DEFAULT_EPOCH_DURATION,
  // Knowledge Chains
  KnowledgeTracker,
  ChainValidator,
  EclipseDetector,
  Inter
};

export default Inter;
