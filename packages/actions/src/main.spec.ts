import process from "node:process";
import { describe, it, vi } from "vitest";

describe("main", () => {
	it("should not run the action when imported as a module", async ({ expect }) => {
		expect.assertions(2);

		const stdout = vi.spyOn(process.stdout, "write").mockReturnValue(true);
		const stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true);

		await import("./main.ts");

		expect(stdout).not.toHaveBeenCalled();
		expect(stderr).not.toHaveBeenCalled();
	});
});
