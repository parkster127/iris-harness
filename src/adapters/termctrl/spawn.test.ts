import { describe, it, expect } from "vitest"
import { Effect } from "effect"
import { listAgents } from "./spawn.js"

describe("termctrl adapter", () => {
  it("lists agents without crashing", async () => {
    const result = await Effect.runPromise(listAgents())
    expect(Array.isArray(result)).toBe(true)
  })
})
