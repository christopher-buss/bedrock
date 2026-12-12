--!strict
local bedrock = require("@bedrock/config")
local t = require("@jest/typecheck")

t.describe("Provisioned places", function()
	t.it("should accept an environment place overlay without placeId", function()
		local config = bedrock.defineConfig({ environments = { production = { places = { lobby = { serverSize = 20 } } } } })
		t.expectTypeOf(config.environments.production.places.lobby.serverSize):toEqualType<<number>>()
	end)

	t.it("should accept templatePlaceId on a root place entry and on a place overlay", function()
		local root: bedrock.PlaceEntry = { templatePlaceId = "95206881" }
		local overlay: bedrock.PlaceOverlay = { templatePlaceId = "4711" }
		t.expectTypeOf(root.templatePlaceId):toEqualType<<string?>>()
		t.expectTypeOf(overlay.templatePlaceId):toEqualType<<string?>>()
	end)
end)
