// src/sdd/dispatcher.ts
// Reads OpenSpec state and decides next action for iris-harness.
// Gentle-AI sdd-status is the source of truth; this layer maps its output
// to harness phases and worktree actions.

import { Effect } from "effect"
import * as GentleAI from "../adapters/gentle-ai/cli.js"
import type { HarnessError, Phase } from "../core/types.js"

export type SddNext =
  | "sdd-new" // no active change → create one
  | "select-change" // ambiguous; user must pick
  | "explore" // need exploration before proposal
  | "propose" // need proposal.md
  | "spec" // need specs/**
  | "design" // need design.md
  | "tasks" // need tasks.md
  | "planning" // umbrella for propose/spec/design/tasks
  | "coding"
  | "verify"
  | "archive"
  | "idle"

export interface SddDispatch {
  readonly change: string | null
  readonly next: SddNext
  readonly planningHome: string
  readonly details: GentleAI.SddStatus
}

const hasArtifact = (
  paths: ReadonlyArray<string> | null,
): boolean => paths !== null && paths.length > 0

const mapNextRecommended = (status: GentleAI.SddStatus): SddNext => {
  switch (status.nextRecommended) {
    case "apply":
      return "coding"
    case "verify":
      return "verify"
    case "archive":
      return "archive"
    case "sdd-new":
      return "sdd-new"
    case "select-change":
      return "select-change"
    case "resolve-blockers":
      // Walk the artifact dependency graph to name the first missing artifact.
      if (status.artifacts.proposal !== "done") return "propose"
      if (status.artifacts.specs !== "done") return "spec"
      if (status.artifacts.design !== "done") return "design"
      if (status.artifacts.tasks !== "done") return "tasks"
      return "idle"
    default:
      return "idle"
  }
}

export const dispatch = (
  planningHome: string,
  change?: string,
): Effect.Effect<SddDispatch, HarnessError> =>
  GentleAI.sddStatus(planningHome, change).pipe(
    Effect.map((status) => ({
      change: status.changeName,
      next: mapNextRecommended(status),
      planningHome,
      details: status,
    })),
  )

// Translate the SDD artifact state into a harness Phase for run tracking.
export const sddNextToPhase = (next: SddNext): Phase => {
  switch (next) {
    case "explore":
    case "propose":
    case "spec":
    case "design":
    case "tasks":
    case "planning":
      return "planning"
    case "coding":
      return "coding"
    case "verify":
      return "verify"
    case "archive":
      return "archive"
    case "idle":
      return "complete"
    case "sdd-new":
    case "select-change":
      return "discovery"
  }
}

// True when the change has all required core artifacts (proposal, specs, design, tasks)
// and at least one task exists. Does not imply tasks are complete.
export const isPlanningComplete = (status: GentleAI.SddStatus): boolean =>
  status.artifacts.proposal === "done" &&
  status.artifacts.specs === "done" &&
  status.artifacts.design === "done" &&
  status.artifacts.tasks === "done" &&
  status.taskProgress.total > 0

// True when all task checkboxes are complete and verify report is passing.
export const isReadyForArchive = (status: GentleAI.SddStatus): boolean =>
  status.taskProgress.allComplete && status.dependencies.archive === "all_done"
