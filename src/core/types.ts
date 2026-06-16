// src/core/types.ts
// Domain types for iris-harness

import type { Effect } from "effect"
import type { SkillEntry } from "../adapters/skills/registry.js"
import type { WorkspaceLayout } from "../adapters/workspace/layout.js"
export type { WorkspaceLayout }
export type { SkillEntry }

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
  readonly projectRoot: string
  readonly createdAt: string
  readonly updatedAt: string
  readonly phases: ReadonlyArray<PhaseState>
  readonly currentPhase: Phase
  readonly memory: ReadonlyArray<MemoryEntry>
  readonly context: ReadonlyArray<ContextEntry>
  readonly worktrees: ReadonlyArray<WorktreeEntry>
  readonly layout: WorkspaceLayout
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
  readonly task: string
  readonly status: "pending" | "running" | "completed" | "failed" | "merged"
  readonly createdAt: string
  readonly retryCount?: number
  readonly lastFeedback?: string
}

export interface VerificationResult {
  readonly passed: boolean
  readonly command: string
  readonly stdout: string
  readonly stderr: string
  readonly exitCode: number
}

export interface SddNewResult {
  readonly changeName: string
  readonly changeRoot: string
  readonly scaffolded: boolean
}

export interface SddSyncResult {
  readonly change: string | null
  readonly next: string
  readonly phase: Phase
  readonly phaseStatus: PhaseStatus
  readonly blockedReasons: ReadonlyArray<string>
}

export type HarnessError =
  | { readonly _tag: "RunNotFound"; readonly runId: string }
  | { readonly _tag: "PhaseNotFound"; readonly phase: Phase }
  | { readonly _tag: "EngramUnavailable"; readonly message: string }
  | { readonly _tag: "GentleAiUnavailable"; readonly message: string }
  | { readonly _tag: "WorktreeError"; readonly message: string }
  | { readonly _tag: "VerificationFailed"; readonly command: string; readonly exitCode: number }

export interface Harness {
  readonly startRun: (
    project: string,
    title: string,
    projectRoot: string,
  ) => Effect.Effect<Run, HarnessError>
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
  readonly sddNew: (
    runId: string,
    changeName: string,
  ) => Effect.Effect<SddNewResult, HarnessError>
  readonly refreshSkillRegistry: (
    runId: string,
    directory?: string,
  ) => Effect.Effect<{ registryPath: string; skillCount: number; regenerated: boolean }, HarnessError>
  readonly sddSync: (
    runId: string,
    changeName?: string,
  ) => Effect.Effect<SddSyncResult, HarnessError>
  readonly runPhase: (
    runId: string,
    changeName?: string,
    repoName?: string,
  ) => Effect.Effect<
    {
      phase: Phase
      next: string
      worktreeId?: string
      agentId?: string
      repo?: string
      skills: ReadonlyArray<SkillEntry>
    },
    HarnessError
  >
  readonly createWorktree: (
    runId: string,
    repo: string,
    branch: string,
    task: string,
    baseBranch?: string,
  ) => Effect.Effect<WorktreeEntry, HarnessError>
  readonly spawnAgent: (runId: string, worktreeId: string) => Effect.Effect<WorktreeEntry, HarnessError>
  readonly stopAgent: (runId: string, worktreeId: string) => Effect.Effect<WorktreeEntry, HarnessError>
  readonly commitWorktree: (
    runId: string,
    worktreeId: string,
    message: string,
  ) => Effect.Effect<WorktreeEntry, HarnessError>
  readonly mergeWorktree: (
    runId: string,
    worktreeId: string,
    targetBranch: string,
  ) => Effect.Effect<WorktreeEntry, HarnessError>
  readonly removeWorktree: (runId: string, worktreeId: string) => Effect.Effect<void, HarnessError>
  readonly verify: (runId: string, command: string) => Effect.Effect<VerificationResult, HarnessError>
  readonly phaseStatus: (
    runId: string,
    worktreeId?: string,
  ) => Effect.Effect<
    {
      runId: string
      phase: Phase
      phaseStatus: PhaseStatus
      worktrees: ReadonlyArray<{
        id: string
        repo: string
        branch: string
        status: string
        agentId: string
        termctrlStatus?: "running" | "stopped" | "unknown"
        snapshot?: string
        feedback?: string
        recommendation?: string
      }>
    },
    HarnessError
  >
}
