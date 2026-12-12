--!strict
local bedrock = require("@bedrock/config")
local t = require("@jest/typecheck")

t.describe("Resource entry shapes", function()
	t.it("should mirror the universe schema without enforcing universe-id placement", function()
		type SocialLink = { title: string, uri: string, [string]: never }
		type Expected = {
			[string]: never,
			consoleEnabled: boolean?,
			desktopEnabled: boolean?,
			discordSocialLink: (SocialLink | "$none")?,
			displayName: string?,
			facebookSocialLink: (SocialLink | "$none")?,
			groupId: string?,
			guildedSocialLink: (SocialLink | "$none")?,
			icon: ({ ["en-us"]: string, [string]: never } | "$none")?,
			mobileEnabled: boolean?,
			privateServerPriceRobux: (number | "$none")?,
			robloxGroupSocialLink: (SocialLink | "$none")?,
			startPlace: string?,
			tabletEnabled: boolean?,
			twitchSocialLink: (SocialLink | "$none")?,
			twitterSocialLink: (SocialLink | "$none")?,
			universeId: string?,
			voiceChatEnabled: boolean?,
			visibility: ("public" | "private")?,
			vrEnabled: boolean?,
			youtubeSocialLink: (SocialLink | "$none")?,
		}
		t.expectType<<bedrock.UniverseEntry>>():toEqualType<<Expected>>()
	end)

	t.it("should mirror the game-pass schema", function()
		type Expected = {
			movedFrom: string?,
			[string]: never,
			isManagedPricingEnabled: boolean?,
			name: string,
			description: string,
			icon: { ["en-us"]: string, [string]: never }?,
			price: (number | "$none")?,
			redacted: (boolean | bedrock.RedactedGamePassOverride)?,
		}
		t.expectType<<bedrock.GamePassEntry>>():toEqualType<<Expected>>()
	end)

	t.it("should mirror the place schema", function()
		type Expected = {
			movedFrom: string?,
			[string]: never,
			description: string?,
			displayName: string?,
			filePath: string?,
			icon: ({ ["en-us"]: string, [string]: never } | "$none")?,
			redacted: (boolean | bedrock.RedactedPlaceOverride)?,
			serverSize: number?,
			templatePlaceId: string?,
		}
		t.expectType<<bedrock.PlaceEntry>>():toEqualType<<Expected>>()
	end)

	t.it("should mirror the developer-product schema", function()
		type Expected = {
			movedFrom: string?,
			[string]: never,
			isManagedPricingEnabled: boolean?,
			name: string,
			description: string,
			icon: { ["en-us"]: string, [string]: never }?,
			price: (number | "$none")?,
			redacted: (boolean | bedrock.RedactedDeveloperProductOverride)?,
		}
		t.expectType<<bedrock.DeveloperProductEntry>>():toEqualType<<Expected>>()
	end)
	t.it("should mirror the badge schema", function()
		type Expected = {
			movedFrom: string?,
			[string]: never,
			name: string,
			description: string,
			enabled: boolean?,
			icon: { ["en-us"]: string, [string]: never }?,
			redacted: (boolean | bedrock.RedactedBadgeOverride)?,
		}
		t.expectType<<bedrock.BadgeEntry>>():toEqualType<<Expected>>()
	end)
end)
