import { describe, it } from "vitest";

import { tryCatch, tryCatchAsync } from "./try-catch";

describe(tryCatchAsync, () => {
	it("should return success result when promise resolves", async ({ expect }) => {
		expect.assertions(1);

		const result = await tryCatchAsync(Promise.resolve("hello"));

		expect(result).toStrictEqual({ data: "hello", success: true });
	});

	it("should return failure result when promise rejects with an error", async ({ expect }) => {
		expect.assertions(1);

		const error = new Error("boom");
		const result = await tryCatchAsync(Promise.reject(error));

		expect(result).toStrictEqual({ err: error, success: false });
	});

	it("should wrap non-error rejection in an Error instance", async ({ expect }) => {
		expect.assertions(1);

		// eslint-disable-next-line ts/prefer-promise-reject-errors -- intentionally testing non-Error rejection
		const result = await tryCatchAsync(Promise.reject("string failure"));

		expect(result).toStrictEqual({
			err: new Error("string failure"),
			success: false,
		});
	});
});

describe(tryCatch, () => {
	it("should return success result when the function returns", ({ expect }) => {
		expect.assertions(1);

		expect(tryCatch(() => "hello")).toStrictEqual({ data: "hello", success: true });
	});

	it("should return failure result when the function throws", ({ expect }) => {
		expect.assertions(1);

		const error = new Error("boom");

		expect(
			tryCatch(() => {
				throw error;
			}),
		).toStrictEqual({ err: error, success: false });
	});
});
