// src/index.ts
// Public API surface for iris-harness

export { makeHarness, HarnessLive } from "./core/harness.js"
export type {
  Harness,
  Run,
  Phase,
  PhaseState,
  PhaseStatus,
  MemoryEntry,
  WorktreeEntry,
  VerificationResult,
  HarnessError,
} from "./core/types.js"
export * as Engram from "./adapters/engram/client.js"
export * as GentleAI from "./adapters/gentle-ai/cli.js"
export * as SDD from "./sdd/dispatcher.js"
import IrisHarnessPlugin from "./plugins/opencode.js"
export { IrisHarnessPlugin }
