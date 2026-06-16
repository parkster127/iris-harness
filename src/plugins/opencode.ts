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
import {
  formatStartRun,
  formatGetRun,
  formatUpdatePhase,
  formatRunPhase,
  formatPhaseStatus,
  formatVerify,
  formatSddNew,
  formatMemory,
  formatSkillRegistry,
  formatWorktreeOp,
  formatError,
} from "./formatters.js"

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

export const IrisHarnessPlugin: Plugin = async ({ project, directory }) => {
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
          project_root: z.string().optional().describe("Project root directory; defaults to current"),
          load_context: z.boolean().optional().describe("Load Engram context for this project"),
        },
        async execute(args: {
          title: string
          project?: string
          project_root?: string
          load_context?: boolean
        }) {
          const runProject = args.project ?? currentProject
          const projectRoot = args.project_root ?? currentDirectory
          const effect = Effect.gen(function* () {
            const run = yield* harness.startRun(runProject, args.title, projectRoot)
            if (args.load_context) {
              yield* harness.loadContext(run.runId, runProject)
            }
            return run
          })
          const result = await Effect.runPromise(effect)
          return formatStartRun(result)
        },
      },

      iris_harness_get: {
        description: "Get the current state of a harness run by run_id.",
        args: { run_id: z.string().describe("Run ID returned by iris_harness_start") },
        async execute(args: { run_id: string }) {
          const result = await Effect.runPromise(harness.getRun(args.run_id))
          return formatGetRun(result)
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
          return formatUpdatePhase(result)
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
          return formatMemory(result)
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
          return formatVerify(result)
        },
      },

      iris_sdd_new: {
        description:
          "Create a new OpenSpec SDD change under openspec/changes/<change>. Scaffolds proposal.md and specs/.",
        args: {
          run_id: z.string().describe("Run ID to associate with the change"),
          change_name: z.string().describe("Short kebab-case change name"),
        },
        async execute(args: { run_id: string; change_name: string }) {
          const result = await Effect.runPromise(harness.sddNew(args.run_id, args.change_name))
          return formatSddNew(result)
        },
      },

      iris_sdd_sync: {
        description:
          "Sync harness run phase with Gentle-AI SDD status. Reads sdd-status and advances the run phase.",
        args: {
          run_id: z.string(),
          change: z.string().optional().describe("Change name; uses run title or active change if omitted"),
        },
        async execute(args: { run_id: string; change?: string }) {
          const result = await Effect.runPromise(harness.sddSync(args.run_id, args.change))
          return JSON.stringify(result, null, 2)
        },
      },

      iris_sdd_status: {
        description:
          "Get native Gentle-AI SDD status for an OpenSpec change. Uses PLANNING_HOME env.",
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

      iris_worktree_create: {
        description:
          "Create a git worktree for a discovered repo and register it in the run. Repo name is discovered dynamically from project root.",
        args: {
          run_id: z.string(),
          repo: z.string().describe("Repo name or relative path discovered under project root"),
          branch: z.string().describe("Branch name to create/use"),
          task: z.string().describe("Task prompt for the agent that will work here"),
          base_branch: z.string().optional().describe("Base branch for new branch"),
        },
        async execute(args: {
          run_id: string
          repo: string
          branch: string
          task: string
          base_branch?: string
        }) {
          const result = await Effect.runPromise(
            harness.createWorktree(args.run_id, args.repo, args.branch, args.task, args.base_branch),
          )
          return formatWorktreeOp("created", result)
        },
      },

      iris_worktree_spawn: {
        description: "Spawn an OpenCode agent in a worktree via termctrl.",
        args: {
          run_id: z.string(),
          worktree_id: z.string(),
        },
        async execute(args: { run_id: string; worktree_id: string }) {
          const result = await Effect.runPromise(
            harness.spawnAgent(args.run_id, args.worktree_id),
          )
          return formatWorktreeOp("spawned", result)
        },
      },

      iris_worktree_stop: {
        description: "Stop the OpenCode agent running in a worktree.",
        args: {
          run_id: z.string(),
          worktree_id: z.string(),
        },
        async execute(args: { run_id: string; worktree_id: string }) {
          const result = await Effect.runPromise(
            harness.stopAgent(args.run_id, args.worktree_id),
          )
          return formatWorktreeOp("stopped", result)
        },
      },

      iris_worktree_commit: {
        description: "Commit all changes in a worktree.",
        args: {
          run_id: z.string(),
          worktree_id: z.string(),
          message: z.string(),
        },
        async execute(args: { run_id: string; worktree_id: string; message: string }) {
          const result = await Effect.runPromise(
            harness.commitWorktree(args.run_id, args.worktree_id, args.message),
          )
          return formatWorktreeOp("committed", result)
        },
      },

      iris_worktree_merge: {
        description: "Merge a worktree branch into a target branch in the repo.",
        args: {
          run_id: z.string(),
          worktree_id: z.string(),
          target_branch: z.string(),
        },
        async execute(args: {
          run_id: string
          worktree_id: string
          target_branch: string
        }) {
          const result = await Effect.runPromise(
            harness.mergeWorktree(args.run_id, args.worktree_id, args.target_branch),
          )
          return formatWorktreeOp("merged", result)
        },
      },

      iris_worktree_remove: {
        description: "Remove a worktree and stop its agent.",
        args: {
          run_id: z.string(),
          worktree_id: z.string(),
        },
        async execute(args: { run_id: string; worktree_id: string }) {
          await Effect.runPromise(harness.removeWorktree(args.run_id, args.worktree_id))
          return `Worktree ${args.worktree_id} removed`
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

      iris_skill_registry_refresh: {
        description:
          "Refresh the skill registry natively by scanning project and user skill directories. Writes .atl/skill-registry.md.",
        args: {
          run_id: z.string().describe("Run ID to associate the registry refresh with"),
          directory: z.string().optional().describe("Directory to scan; defaults to run project root"),
        },
        async execute(args: { run_id: string; directory?: string }) {
          const result = await Effect.runPromise(harness.refreshSkillRegistry(args.run_id, args.directory))
          return formatSkillRegistry(result)
        },
      },

      iris_run_phase: {
        description:
          "Automate one SDD phase: sync SDD state, refresh skills, and spawn an agent (worktree for coding, project root for planning). Discovers repos dynamically under project root.",
        args: {
          run_id: z.string(),
          change: z.string().optional().describe("Change name; uses active change if omitted"),
          repo: z.string().optional().describe("Target repo name; auto-detected if omitted"),
        },
        async execute(args: { run_id: string; change?: string; repo?: string }) {
          const result = await Effect.runPromise(harness.runPhase(args.run_id, args.change, args.repo))
          return formatRunPhase(result)
        },
      },

      iris_harness_phase_status: {
        description:
          "Poll the status of a harness phase. Returns the run's current phase, the status of each worktree, and a recent termctrl screen snapshot for any running agents. If worktree_id is omitted, reports on all worktrees in the run.",
        args: {
          run_id: z.string(),
          worktree_id: z.string().optional().describe("Specific worktree ID to poll; omit for all"),
        },
        async execute(args: { run_id: string; worktree_id?: string }) {
          const result = await Effect.runPromise(harness.phaseStatus(args.run_id, args.worktree_id))
          return formatPhaseStatus(result)
        },
      },
    },
  }
}

const IrisHarnessPluginDefault = IrisHarnessPlugin
export default IrisHarnessPluginDefault
