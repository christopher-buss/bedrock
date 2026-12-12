--!strict
local bedrock = require("@bedrock/config")
local t = require("@jest/typecheck")

t.describe("Universe groupId", function()
	t.it("should accept a groupId on the root universe and on an Environment overlay", function()
		local config = bedrock.defineConfig({
			universe = { universeId = "111", groupId = "42" },
			environments = { production = {} },
		})
		t.expectTypeOf(config.universe.groupId):toEqualType<<string>>()
		local environment = bedrock.defineEnvironment({ universe = { groupId = "7" } })
		t.expectTypeOf(environment.universe.groupId):toEqualType<<string>>()
	end)

	t.it("should reject a groupId that is not a string", function()
		-- @expect-error
		local root = bedrock.defineConfig({ environments = { production = {} }, universe = { universeId = "111", groupId = 42 } })
		-- @expect-error
		local environment = bedrock.defineEnvironment({ universe = { groupId = true } })
	end)
end)
