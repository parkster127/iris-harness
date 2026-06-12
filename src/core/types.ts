// src/core/types.ts
// Domain types for iris-harness

import type { Effect } from "effect"

export type Phase =
  | "discovery"
  | "research"
  | "planning"
  | "coding"
  | "verify"
  | "review"
  | "fix"
  | "archive"
  | "complete"

export type PhaseStatus = "pending" | "in_progress" | "completed" | "failed" | "blocked"

export interface PhaseState {
  readonly name: Phase
  readonly status: PhaseStatus
  readonly startedAt?: string
  readonly completedAt?: string
  readonly error?: string
  readonly artifacts: readonly string[]
}

export interface Run {
  readonly runId: string
  readonly project: string
  readonly title: string
  readonly createdAt: string
  readonly updatedAt: string
  readonly phases: ReadonlyArray<PhaseState>
  readonly currentPhase: Phase
  readonly memory: ReadonlyArray<MemoryEntry>
  readonly context: ReadonlyArray<ContextEntry>
  readonly worktrees: ReadonlyArray<WorktreeEntry>
}

export interface MemoryEntry {
  readonly id: string
  readonly phase: Phase
  readonly title: string
  readonly content: string
  readonly source: "engram" | "gentle-ai" | "harness"
  readonly timestamp: string
}

export interface ContextEntry {
  readonly source: "engram" | "gentle-ai"
  readonly content: string
  readonly timestamp: string
}

export interface WorktreeEntry {
  readonly id: string
  readonly repo: string
  readonly branch: string
  readonly path: string
  readonly agentId: string
  readonly status: "pending" | "running" | "completed" | "failed"
}

export interface VerificationResult {
  readonly passed: boolean
  readonly command: string
  readonly stdout: string
  readonly stderr: string
  readonly exitCode: number
}

export type HarnessError =
  | { readonly _tag: "RunNotFound"; readonly runId: string }
  | { readonly _tag: "PhaseNotFound"; readonly phase: Phase }
  | { readonly _tag: "EngramUnavailable"; readonly message: string }
  | { readonly _tag: "GentleAiUnavailable"; readonly message: string }
  | { readonly _tag: "WorktreeError"; readonly message: string }
  | { readonly _tag: "VerificationFailed"; readonly command: string; readonly exitCode: number }

export interface Harness {
  readonly startRun: (project: string, title: string) => Effect.Effect<Run, HarnessError>
  readonly getRun: (runId: string) => Effect.Effect<Run, HarnessError>
  readonly updatePhase: (
    runId: string,
    phase: Phase,
    status: PhaseStatus,
    error?: string,
  ) => Effect.Effect<Run, HarnessError>
  readonly addMemory: (
    runId: string,
    entry: Omit<MemoryEntry, "id" | "timestamp">,
  ) => Effect.Effect<Run, HarnessError>
  readonly loadContext: (runId: string, project: string) => Effect.Effect<Run, HarnessError>
  readonly delegateToWorktree: (
    runId: string,
    repo: string,
    branch: string,
    task: string,
  ) => Effect.Effect<WorktreeEntry, HarnessError>
  readonly verify: (runId: string, command: string) => Effect.Effect<VerificationResult, HarnessError>
}
