import { describe, it, expect } from "vitest"
import { Effect } from "effect"
import { health } from "./cli.js"

describe("Gentle-AI adapter", () => {
  it("returns a boolean for health", async () => {
    const result = await Effect.runPromise(health())
    expect(typeof result).toBe("boolean")
  })
})
