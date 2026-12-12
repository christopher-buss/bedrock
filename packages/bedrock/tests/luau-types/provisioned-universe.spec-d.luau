--!strict
local bedrock = require("@bedrock/config")
local t = require("@jest/typecheck")

-- Luau checks only the type of startPlace. The rules that a provisioned
-- universe needs one and that it names a place entry in each Environment
-- compare two collections, so the TypeScript schema narrow enforces them.
t.describe("Provisioned universes", function()
	t.it("should accept a root universe with startPlace and no universeId", function()
		local config = bedrock.defineConfig({
			universe = { startPlace = "lobby", groupId = "42" },
			places = { lobby = { displayName = "Lobby" } },
			environments = { production = {} },
		})
		t.expectTypeOf(config.universe.startPlace):toEqualType<<string>>()
	end)

	t.it("should accept an Environment overlay that provisions its universe", function()
		local config = bedrock.defineConfig({
			environments = {
				production = { universe = { universeId = "111" } },
				sandbox = { universe = { startPlace = "lobby" }, places = { lobby = {} } },
			},
		})
		t.expectTypeOf(config.environments.sandbox.universe.startPlace):toEqualType<<string>>()
	end)

	t.it("should reject a startPlace that is not a string", function()
		-- @expect-error
		local universe: bedrock.UniverseEntry = { startPlace = 7 }
		-- @expect-error
		local environment = bedrock.defineEnvironment({ universe = { startPlace = true } })
	end)
end)
