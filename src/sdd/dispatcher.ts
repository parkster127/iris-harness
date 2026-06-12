// src/sdd/dispatcher.ts
// Reads OpenSpec state and decides next action

import { Effect } from "effect"
import * as GentleAI from "../adapters/gentle-ai/cli.js"
import type { HarnessError, Phase } from "../core/types.js"

export interface SddDispatch {
  readonly change: string | null
  readonly next: Phase | "sdd-new" | "idle"
  readonly planningHome: string
  readonly details: GentleAI.SddStatus
}

export const dispatch = (
  planningHome: string,
  change?: string,
): Effect.Effect<SddDispatch, HarnessError> =>
  GentleAI.sddStatus(planningHome, change).pipe(
    Effect.map((status) => {
      const next: Phase | "sdd-new" | "idle" =
        status.changeName === null
          ? "sdd-new"
          : status.summary.apply === "blocked"
            ? "planning"
            : status.summary.apply === "in_progress" || status.summary.tasks !== "0/0 complete"
              ? "coding"
              : status.summary.verify === "blocked" || status.summary.verify === "pending"
                ? "verify"
                : status.summary.archive === "blocked"
                  ? "archive"
                  : "idle"

      return {
        change: status.changeName,
        next,
        planningHome,
        details: status,
      }
    }),
  )
