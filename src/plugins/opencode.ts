// src/plugins/opencode.ts
// OpenCode plugin for iris-harness — NO STUBS

import type { Plugin } from "@opencode-ai/plugin"
import { z } from "zod"
import { Effect } from "effect"
import { makeHarness } from "../core/harness.js"
import * as Engram from "../adapters/engram/client.js"
import * as GentleAI from "../adapters/gentle-ai/cli.js"
import * as SDD from "../sdd/dispatcher.js"
import type { Phase } from "../core/types.js"

const phaseSchema = z.enum([
  "discovery",
  "research",
  "planning",
  "coding",
  "verify",
  "review",
  "fix",
  "archive",
  "complete",
])

const IrisHarnessPlugin: Plugin = async ({ project, directory }) => {
  const harness = makeHarness()
  const currentProject = typeof project === "string" ? project : project?.id ?? "unknown"
  const currentDirectory = directory ?? "."

  return {
    tool: {
      iris_harness_start: {
        description:
          "Start a new harness run. Creates a run ID, persists state, and optionally loads Engram context.",
        args: {
          title: z.string().describe("Title of the run"),
          project: z.string().optional().describe("Project slug; defaults to current project"),
          load_context: z.boolean().optional().describe("Load Engram context for this project"),
        },
        async execute(args: { title: string; project?: string; load_context?: boolean }) {
          const runProject = args.project ?? currentProject
          const effect = Effect.gen(function* () {
            const run = yield* harness.startRun(runProject, args.title)
            if (args.load_context) {
              yield* harness.loadContext(run.runId, runProject)
            }
            return run
          })
          const result = await Effect.runPromise(effect)
          return JSON.stringify(result, null, 2)
        },
      },

      iris_harness_get: {
        description: "Get the current state of a harness run by run_id.",
        args: { run_id: z.string().describe("Run ID returned by iris_harness_start") },
        async execute(args: { run_id: string }) {
          const result = await Effect.runPromise(harness.getRun(args.run_id))
          return JSON.stringify(result, null, 2)
        },
      },

      iris_harness_phase: {
        description: "Update the status of a harness run phase.",
        args: {
          run_id: z.string(),
          phase: phaseSchema,
          status: z.enum(["pending", "in_progress", "completed", "failed", "blocked"]),
          error: z.string().optional(),
        },
        async execute(args: {
          run_id: string
          phase: Phase
          status: "pending" | "in_progress" | "completed" | "failed" | "blocked"
          error?: string
        }) {
          const result = await Effect.runPromise(
            harness.updatePhase(args.run_id, args.phase, args.status, args.error),
          )
          return JSON.stringify(result, null, 2)
        },
      },

      iris_harness_memory: {
        description:
          "Save a memory entry to the run and persist it to Engram. Call after decisions, bug fixes, or discoveries.",
        args: {
          run_id: z.string(),
          title: z.string(),
          content: z.string(),
          phase: phaseSchema,
        },
        async execute(args: {
          run_id: string
          title: string
          content: string
          phase: Phase
        }) {
          const result = await Effect.runPromise(
            harness.addMemory(args.run_id, {
              title: args.title,
              content: args.content,
              phase: args.phase,
              source: "harness",
            }),
          )
          return JSON.stringify(result, null, 2)
        },
      },

      iris_harness_verify: {
        description: "Run a verification command (e.g. pnpm type-check) and record the result.",
        args: {
          run_id: z.string(),
          command: z.string().describe("Shell command to run"),
        },
        async execute(args: { run_id: string; command: string }) {
          const result = await Effect.runPromise(harness.verify(args.run_id, args.command))
          return JSON.stringify(result, null, 2)
        },
      },

      iris_engram_health: {
        description: "Check if Engram server is reachable.",
        args: {},
        async execute() {
          const healthy = await Effect.runPromise(Engram.engramHealth())
          return healthy ? "Engram: reachable" : "Engram: unreachable"
        },
      },

      iris_engram_save: {
        description: "Save an observation directly to Engram.",
        args: {
          title: z.string(),
          content: z.string(),
          project: z.string().optional(),
          type: z.string().default("observation"),
        },
        async execute(args: {
          title: string
          content: string
          project?: string
          type?: string
        }) {
          const runProject = args.project ?? currentProject
          const result = await Effect.runPromise(
            Engram.saveObservation({
              title: args.title,
              content: args.content,
              project: runProject,
              type: args.type ?? "observation",
            }),
          )
          return JSON.stringify(result, null, 2)
        },
      },

      iris_gentle_ai_health: {
        description: "Check if Gentle-AI CLI is available.",
        args: {},
        async execute() {
          const healthy = await Effect.runPromise(GentleAI.health())
          return healthy ? "Gentle-AI: available" : "Gentle-AI: unavailable"
        },
      },

      iris_sdd_status: {
        description:
          "Get native Gentle-AI SDD status for an OpenSpec change. Requires --planning-home.",
        args: {
          planning_home: z.string().describe("Path to openspec root"),
          change: z.string().optional().describe("Change name"),
        },
        async execute(args: { planning_home: string; change?: string }) {
          const result = await Effect.runPromise(SDD.dispatch(args.planning_home, args.change))
          return JSON.stringify(result, null, 2)
        },
      },

      iris_sdd_continue: {
        description: "Get Gentle-AI SDD dispatcher routing for next action.",
        args: {
          planning_home: z.string(),
          change: z.string().optional(),
        },
        async execute(args: { planning_home: string; change?: string }) {
          const result = await Effect.runPromise(
            GentleAI.sddContinue(args.planning_home, args.change),
          )
          return JSON.stringify(result, null, 2)
        },
      },

      iris_skill_registry_refresh: {
        description: "Refresh Gentle-AI skill registry for a directory.",
        args: {
          directory: z.string().optional().describe("Directory to scan; defaults to current"),
        },
        async execute(args: { directory?: string }) {
          const dir = args.directory ?? currentDirectory
          await Effect.runPromise(GentleAI.refreshSkillRegistry(dir))
          return `Skill registry refreshed for ${dir}`
        },
      },
    },
  }
}
export default IrisHarnessPlugin
