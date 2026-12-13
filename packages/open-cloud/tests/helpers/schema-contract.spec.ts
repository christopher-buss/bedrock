import { describe, it } from "vitest";

import type { HttpRequest } from "#src/internal/http/types";
import { type SchemaViolation, validateMultipartContract } from "./schema-contract.ts";

const ICON_URL = "/assets/v1/assets/456?updateMask=icon";
const CREATE_ASSET_URL = "/assets/v1/assets";
const THUMBNAILS_URL = "/thumbnail-personalization-api/v1/universes/1/thumbnails/uploads";

function multipart(
	method: HttpRequest["method"],
	url: string,
): (body: FormData) => Promise<Array<SchemaViolation>> {
	return async (body) => validateMultipartContract({ body, method, url }, body);
}

function image(): Blob {
	return new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" });
}

describe(validateMultipartContract, () => {
	describe("multipart bodies", () => {
		it("should report a field part that is encoded as a file", async ({ expect }) => {
			expect.assertions(1);

			const body = new FormData();
			body.append("request", new Blob(["{}"], { type: "application/json" }), "request.json");

			await expect(multipart("PATCH", ICON_URL)(body)).resolves.toStrictEqual([
				{
					direction: "request",
					errors: [
						'part "request" is a field but is encoded as a file with filename "request.json"',
					],
					method: "PATCH",
					pathTemplate: "/assets/v1/assets/{assetId}",
					url: ICON_URL,
				},
			]);
		});

		// Node encodes `filename="blob"`; Bun encodes `filename=""`, which
		// Roblox reads as a field.
		it.skipIf("Bun" in globalThis)(
			"should report a field part appended as a Blob without a filename under Node",
			async ({ expect }) => {
				expect.assertions(1);

				const body = new FormData();
				body.append("request", new Blob(["{}"], { type: "application/json" }));

				await expect(multipart("PATCH", ICON_URL)(body)).resolves.toStrictEqual([
					expect.objectContaining({
						errors: [
							'part "request" is a field but is encoded as a file with filename "blob"',
						],
					}),
				]);
			},
		);

		it("should report a binary part that has no filename", async ({ expect }) => {
			expect.assertions(1);

			const body = new FormData();
			body.append("request", "{}");
			body.append("fileContent", "not a file");

			await expect(multipart("POST", CREATE_ASSET_URL)(body)).resolves.toStrictEqual([
				expect.objectContaining({
					errors: ['part "fileContent" is a file (format: binary) but has no filename'],
				}),
			]);
		});

		it("should report a binary array item that has no filename", async ({ expect }) => {
			expect.assertions(1);

			const body = new FormData();
			body.append("files", image(), "a.png");
			body.append("files", "not a file");

			await expect(multipart("POST", THUMBNAILS_URL)(body)).resolves.toStrictEqual([
				expect.objectContaining({
					errors: ['part "files" is a file (format: binary) but has no filename'],
				}),
			]);
		});

		it("should report a part the schema does not declare", async ({ expect }) => {
			expect.assertions(1);

			const body = new FormData();
			body.append("request", "{}");
			body.append("extra", "value");

			await expect(multipart("PATCH", ICON_URL)(body)).resolves.toStrictEqual([
				expect.objectContaining({
					errors: ['part "extra" is not declared by the multipart schema'],
				}),
			]);
		});

		it("should accept string fields and binary parts with a filename", async ({ expect }) => {
			expect.assertions(1);

			const body = new FormData();
			body.append("request", "{}");
			body.append("fileContent", image(), "icon.png");

			await expect(multipart("POST", CREATE_ASSET_URL)(body)).resolves.toStrictEqual([]);
		});

		it("should not read header-like text inside a field as a part header", async ({
			expect,
		}) => {
			expect.assertions(1);

			const body = new FormData();
			body.append("request", 'ok\r\nContent-Disposition: form-data; name="extra"\r\n');
			body.append("fileContent", image(), "icon.png");

			await expect(multipart("POST", CREATE_ASSET_URL)(body)).resolves.toStrictEqual([]);
		});

		it("should skip a FormData body on an operation with no multipart schema", async ({
			expect,
		}) => {
			expect.assertions(1);

			const body = new FormData();
			body.append("anything", image());

			await expect(multipart("GET", "/assets/v1/assets/456")(body)).resolves.toStrictEqual(
				[],
			);
		});

		it("should skip a request whose url matches no operation", async ({ expect }) => {
			expect.assertions(1);

			const body = new FormData();
			body.append("anything", "value");

			await expect(multipart("POST", "/not/an/operation")(body)).resolves.toStrictEqual([]);
		});
	});
});
