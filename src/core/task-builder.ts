// src/core/task-builder.ts
// Dynamic phase task builder — reads SDD artifacts, AGENTS.md, and Engram
// context to construct phase-specific prompts. NO hardcoded templates.

import { Effect } from "effect"
import * as fs from "node:fs/promises"
import * as path from "node:path"
import type { HarnessError, Phase } from "./types.js"
import type { SkillEntry } from "../adapters/skills/registry.js"
import type { SddStatus } from "../adapters/gentle-ai/cli.js"
import * as Engram from "../adapters/engram/client.js"

export interface TaskBuildContext {
  readonly phase: Phase
  readonly changeName: string
  readonly projectRoot: string
  readonly repoName?: string
  readonly worktreePath?: string
  readonly skills: ReadonlyArray<SkillEntry>
  readonly sddStatus: SddStatus | null
}

const MAX_FILE_LINES = 80
const MAX_ENGRAM_ITEMS = 3
const MAX_AGENTS_LINES = 60

const readFileSafe = (filePath: string): Effect.Effect<string, never> =>
  Effect.tryPromise({
    try: async () => {
      const content = await fs.readFile(filePath, "utf-8")
      const lines = content.split("\n").slice(0, MAX_FILE_LINES)
      return lines.join("\n")
    },
    catch: () => "",
  }).pipe(Effect.orElseSucceed(() => ""))

const readFullFile = (filePath: string): Effect.Effect<string, never> =>
  Effect.tryPromise({
    try: async () => fs.readFile(filePath, "utf-8"),
    catch: () => "",
  }).pipe(Effect.orElseSucceed(() => ""))

const fileExists = async (p: string): Promise<boolean> => {
  try {
    await fs.access(p)
    return true
  } catch {
    return false
  }
}

const truncate = (text: string, maxLines: number): string => {
  if (!text) return ""
  const lines = text.split("\n")
  if (lines.length <= maxLines) return text
  return lines.slice(0, maxLines).join("\n") + "\n... (truncated)"
}

const getEngramContext = (
  project: string,
): Effect.Effect<string, never> =>
  Effect.gen(function* () {
    const context = yield* Engram.getContext(project).pipe(
      Effect.orElseSucceed(() => [] as ReadonlyArray<string>),
    )
    if (context.length === 0) return ""
    const items = context.slice(0, MAX_ENGRAM_ITEMS)
    const formatted = items
      .map((c, i) => `### ${i + 1}.\n${truncate(c, 15)}`)
      .join("\n\n")
    return formatted
  })

const section = (title: string, content: string): string => {
  if (!content || !content.trim()) return ""
  return `## ${title}\n\n${content.trim()}\n`
}

const buildSkillList = (skills: ReadonlyArray<SkillEntry>): string => {
  if (skills.length === 0) return "(no specific skills for this phase)"
  return skills.map((s) => `- ${s.name}: ${s.path}`).join("\n")
}

const buildConstraints = (phase: Phase): string => {
  const base = [
    "Do NOT delegate or call task().",
    "Do NOT launch sub-agents.",
    "Follow AGENTS.md rules strictly.",
  ]
  if (phase === "coding" || phase === "fix") {
    base.push("Run type-check after each task completion.")
    base.push("Check off tasks in tasks.md as you complete them.")
    base.push("Create or update apply-progress.md with your progress.")
  }
  if (phase === "verify") {
    base.push("Create verify-report.md with your results.")
    base.push("Run the verification commands listed in the task.")
  }
  if (phase === "review") {
    base.push("Check for: TypeScript strict compliance, Zod validation at edges, response format, import conventions.")
  }
  return base.map((c) => `- ${c}`).join("\n")
}

const buildDiscoveryTask = (ctx: TaskBuildContext, agentsRules: string, engramCtx: string): string => {
  const skills = buildSkillList(ctx.skills)
  return `You are an SDD executor for the DISCOVERY phase of change "${ctx.changeName}".

${section("Project Rules (AGENTS.md)", agentsRules)}
${section("Recent Project Memory (Engram)", engramCtx)}
## Your Task

Explore the codebase to understand what this change requires. Read the proposal
at openspec/changes/${ctx.changeName}/proposal.md and identify:

1. What files, modules, or services are affected
2. What the current implementation looks like
3. What risks or dependencies exist

Write your findings to openspec/changes/${ctx.changeName}/discovery-notes.md.

## Skills
Read BEFORE working:
${skills}

## Constraints
${buildConstraints("discovery")}
`
}

const buildResearchTask = (ctx: TaskBuildContext, agentsRules: string, engramCtx: string, proposal: string): string => {
  const skills = buildSkillList(ctx.skills)
  return `You are an SDD executor for the RESEARCH phase of change "${ctx.changeName}".

${section("Proposal", proposal)}
${section("Project Rules (AGENTS.md)", agentsRules)}
${section("Recent Project Memory (Engram)", engramCtx)}
## Your Task

Deep-dive into the codebase areas identified during discovery. For each affected
module, document:

1. Current architecture and data flow
2. Relevant schemas, types, and interfaces
3. Test coverage and verification commands
4. Integration points and boundaries

Write your research to openspec/changes/${ctx.changeName}/research-notes.md.

## Skills
Read BEFORE working:
${skills}

## Constraints
${buildConstraints("research")}
`
}

const buildPlanningTask = (
  ctx: TaskBuildContext,
  agentsRules: string,
  engramCtx: string,
  artifacts: { proposal: string; specs: string; design: string; tasks: string },
  sdd: SddStatus | null,
): string => {
  const skills = buildSkillList(ctx.skills)

  // Determine what's missing
  const missing: string[] = []
  if (sdd) {
    if (sdd.artifacts.proposal !== "done") missing.push("proposal.md — Intent, Scope, Capabilities, Risks")
    if (sdd.artifacts.specs !== "done") missing.push("specs/*.md — Requirements with scenarios")
    if (sdd.artifacts.design !== "done") missing.push("design.md — Technical design and architecture")
    if (sdd.artifacts.tasks !== "done") missing.push("tasks.md — Implementation checklist")
  }

  const existingArtifacts: string[] = []
  if (artifacts.proposal) existingArtifacts.push("### Existing Proposal\n" + truncate(artifacts.proposal, 40))
  if (artifacts.specs) existingArtifacts.push("### Existing Specs\n" + truncate(artifacts.specs, 40))
  if (artifacts.design) existingArtifacts.push("### Existing Design\n" + truncate(artifacts.design, 40))
  if (artifacts.tasks) existingArtifacts.push("### Existing Tasks\n" + truncate(artifacts.tasks, 40))

  return `You are an SDD executor for the PLANNING phase of change "${ctx.changeName}".

${section("Project Rules (AGENTS.md)", agentsRules)}
${section("Recent Project Memory (Engram)", engramCtx)}
## Current SDD State
${missing.length > 0 ? `Missing artifacts:\n${missing.map((m) => `- ${m}`).join("\n")}` : "All core artifacts exist. Review and refine if needed."}

${existingArtifacts.length > 0 ? existingArtifacts.join("\n\n") : "No existing artifacts yet."}

## Your Task

${missing.length > 0
    ? `Create the missing SDD artifacts for this change. Write them to openspec/changes/${ctx.changeName}/.

Follow the SDD methodology:
1. **proposal.md**: Define the intent, scope (in/out), capabilities, and risks
2. **specs/*.md**: Write requirement scenarios (GIVEN/WHEN/THEN format)
3. **design.md**: Technical architecture, affected files, data models
4. **tasks.md**: Implementation checklist with acceptance criteria`
    : `Review and refine existing artifacts. Ensure specs are testable and tasks are granular.`}

## Skills
Read BEFORE working:
${skills}

## Constraints
${buildConstraints("planning")}
`
}

const buildCodingTask = (
  ctx: TaskBuildContext,
  agentsRules: string,
  engramCtx: string,
  artifacts: { proposal: string; specs: string; design: string; tasks: string },
): string => {
  const skills = buildSkillList(ctx.skills)
  const repoInfo = ctx.repoName ? `Working in repo: ${ctx.repoName}` : ""
  const pathInfo = ctx.worktreePath ? `Worktree: ${ctx.worktreePath}` : ""

  return `You are an SDD executor for the CODING phase of change "${ctx.changeName}".
${repoInfo}
${pathInfo}

${section("Change Intent", artifacts.proposal ? truncate(artifacts.proposal, 30) : "(no proposal yet)")}
${section("Specifications", artifacts.specs || "(no specs written yet)")}
${section("Design Decisions", artifacts.design || "(no design written yet)")}
${section("Task Checklist", artifacts.tasks || "(no tasks written yet — implement based on specs)")}
${section("Project Rules (AGENTS.md)", agentsRules)}
${section("Recent Project Memory (Engram)", engramCtx)}
## Your Task

Implement the change task by task:

1. Read the task checklist above (or specs if no tasks yet)
2. Implement each task in order
3. After each task: run type-check, check it off
4. If a task fails type-check, fix before moving to the next
5. Create apply-progress.md tracking what you did

${section("Skills", skills)}

## Constraints
${buildConstraints("coding")}
`
}

const buildVerifyTask = (
  ctx: TaskBuildContext,
  agentsRules: string,
  artifacts: { proposal: string; specs: string; design: string; tasks: string },
): string => {
  const skills = buildSkillList(ctx.skills)

  // Extract verification commands from AGENTS.md
  const verifyCommands = extractVerifyCommands(agentsRules)

  return `You are an SDD executor for the VERIFY phase of change "${ctx.changeName}".

${section("Specifications to Verify Against", artifacts.specs || "(no specs — verify against proposal intent)")}
${section("Implementation Progress", artifacts.tasks || "(no task checklist found)")}
${section("Project Rules (AGENTS.md)", agentsRules)}
## Your Task

Verify that the implementation matches the specifications:

1. Read each specification requirement
2. Check if the implementation satisfies it
3. Run verification commands:
${verifyCommands || "- (no verification commands found in AGENTS.md — run appropriate type-check/build)"}
4. Document results in verify-report.md:
   - PASS/FAIL for each requirement
   - Commands run and their output
   - Any issues found

## Skills
Read BEFORE working:
${skills}

## Constraints
${buildConstraints("verify")}
`
}

const buildReviewTask = (
  ctx: TaskBuildContext,
  agentsRules: string,
): string => {
  const skills = buildSkillList(ctx.skills)

  return `You are an SDD executor for the REVIEW phase of change "${ctx.changeName}".

${section("Project Rules (AGENTS.md)", agentsRules)}
## Your Task

Review the implementation diff against the project rules:

1. Check TypeScript strict compliance (no \`any\`, proper types)
2. Verify Zod validation at input boundaries
3. Check response format consistency ({ success, data } or { success: false, error })
4. Verify import conventions (.js in API NodeNext, aliases in Vite)
5. Check TanStack Query for server state (no useState for server data)
6. Verify no \`document.querySelector\` or manual DOM access
7. Check for Mongoose imports (should not exist in new code)

Write your review to openspec/changes/${ctx.changeName}/review-report.md.

## Skills
Read BEFORE working:
${skills}

## Constraints
${buildConstraints("review")}
`
}

const buildFixTask = (
  ctx: TaskBuildContext,
  agentsRules: string,
  artifacts: { proposal: string; specs: string; design: string; tasks: string },
): string => {
  const skills = buildSkillList(ctx.skills)

  return `You are an SDD executor for the FIX phase of change "${ctx.changeName}".

${section("Specifications", artifacts.specs || "(no specs)")}
${section("Task Checklist", artifacts.tasks || "(no tasks)")}
${section("Project Rules (AGENTS.md)", agentsRules)}
## Your Task

1. Read the verify-report.md for issues found
2. Fix each issue one by one
3. Re-run type-check after each fix
4. Update apply-progress.md with fixes applied

If verify-report.md does not exist, run type-check and fix any errors.

## Skills
Read BEFORE working:
${skills}

## Constraints
${buildConstraints("fix")}
`
}

const buildArchiveTask = (
  ctx: TaskBuildContext,
  artifacts: { proposal: string; specs: string; design: string; tasks: string },
): string => {
  const skills = buildSkillList(ctx.skills)

  return `You are an SDD executor for the ARCHIVE phase of change "${ctx.changeName}".

${section("Specs to Archive", artifacts.specs ? truncate(artifacts.specs, 30) : "(no specs)")}
## Your Task

Archive the completed change:

1. Sync delta specs from openspec/changes/${ctx.changeName}/specs/ to openspec/specs/
2. Move the change from openspec/changes/ to openspec/archive/
3. Update any references in openspec/

## Skills
Read BEFORE working:
${skills}

## Constraints
${buildConstraints("archive")}
`
}

const extractVerifyCommands = (agentsRules: string): string => {
  if (!agentsRules) return ""
  const lines = agentsRules.split("\n")
  const commands: string[] = []
  let inCommands = false
  for (const line of lines) {
    if (/commands|type-check|verify/i.test(line)) inCommands = true
    if (inCommands && /pnpm|npm|yarn/.test(line)) {
      commands.push(line.trim())
    }
    if (inCommands && line.startsWith("##") && commands.length > 0) break
  }
  return commands.map((c) => `- \`${c}\``).join("\n")
}

export const buildPhaseTask = (
  ctx: TaskBuildContext,
): Effect.Effect<string, HarnessError> =>
  Effect.gen(function* () {
    const changeRoot = path.join(ctx.projectRoot, "openspec", "changes", ctx.changeName)

    // Read SDD artifacts from disk
    const proposalPath = path.join(changeRoot, "proposal.md")
    const designPath = path.join(changeRoot, "design.md")
    const tasksPath = path.join(changeRoot, "tasks.md")

    // Find specs (could be multiple files)
    let specsContent = ""
    const specsDir = path.join(changeRoot, "specs")
    const specFiles = yield* Effect.tryPromise({
      try: async () => fs.readdir(specsDir),
      catch: () => null,
    }).pipe(Effect.orElseSucceed(() => null as string[] | null))
    if (specFiles) {
      const specContents: string[] = []
      for (const sf of specFiles.filter((f) => f.endsWith(".md"))) {
        const content = yield* readFullFile(path.join(specsDir, sf))
        if (content) specContents.push(`### ${sf}\n${truncate(content, 40)}`)
      }
      specsContent = specContents.join("\n\n")
    }

    // Read verify-report.md if exists (for fix phase)
    const verifyReportPath = path.join(changeRoot, "verify-report.md")

    // Read AGENTS.md from project root
    const agentsPath = path.join(ctx.projectRoot, "AGENTS.md")
    const agentsRules = yield* readFileSafe(agentsPath)

    // Get Engram context
    const engramCtx = yield* getEngramContext(ctx.projectRoot.split("/").pop() ?? ctx.projectRoot)

    // Read all artifacts
    const proposal = yield* readFullFile(proposalPath)
    const design = yield* readFullFile(designPath)
    const tasks = yield* readFullFile(tasksPath)
    const artifacts = { proposal, specs: specsContent, design, tasks }

    // Build phase-specific prompt
    switch (ctx.phase) {
      case "discovery":
        return buildDiscoveryTask(ctx, agentsRules, engramCtx)
      case "research":
        return buildResearchTask(ctx, agentsRules, engramCtx, proposal)
      case "planning":
        return buildPlanningTask(ctx, agentsRules, engramCtx, artifacts, ctx.sddStatus)
      case "coding":
        return buildCodingTask(ctx, agentsRules, engramCtx, artifacts)
      case "verify":
        return buildVerifyTask(ctx, agentsRules, artifacts)
      case "review":
        return buildReviewTask(ctx, agentsRules)
      case "fix": {
        const verifyReport = yield* readFullFile(verifyReportPath)
        const fixArtifacts = { ...artifacts, specs: verifyReport || artifacts.specs }
        return buildFixTask(ctx, agentsRules, fixArtifacts)
      }
      case "archive":
        return buildArchiveTask(ctx, artifacts)
      case "complete":
        return `Change "${ctx.changeName}" is complete. No further action needed.`
      default:
        return `Unknown phase: ${ctx.phase}`
    }
  })
