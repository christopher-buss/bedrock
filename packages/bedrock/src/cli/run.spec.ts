import process from "node:process";
import { describe, it, vi } from "vitest";

describe("run", () => {
	it("should not parse the command line when imported as a module", async ({ expect }) => {
		expect.assertions(2);

		const stdout = vi.spyOn(process.stdout, "write").mockReturnValue(true);
		const stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true);

		await import("./run.ts");

		expect(stdout).not.toHaveBeenCalled();
		expect(stderr).not.toHaveBeenCalled();
	});
});
