// cspell:ignore IHDR IDAT IEND

// Finds which multipart part name the legacy experience icon and thumbnail
// uploads read the image from. The builders send `request.files` (icon) and
// `gameThumbnailRequest.files` (thumbnail). The vendored spec declares `Files`
// for both. The result decides between a schema patch and a builder change.
//
// Endpoints, all on apis.roblox.com/legacy-game-internationalization/v1:
//
// - GET game-icon/games/{u} (list icons)
// - POST game-icon/games/{u}/language-codes/{lang}
// - DELETE game-icon/games/{u}/language-codes/{lang}
// - POST game-thumbnails/games/{u}/language-codes/{lang}/image
// - DELETE game-thumbnails/games/{u}/language-codes/{lang}/images/{id}
//
// Phases (first argument):
//
// - icon <languageCode>: list the icons, then upload one icon for each part
//   name and delete it after each accepted upload.
// - thumbnail <languageCode>: upload one thumbnail for each part name and
//   delete it after each accepted upload.
//
// Each phase also sends the part name `bogus` as a control. If Roblox accepts
// `bogus`, it does not read the part name and every name passes.
//
// Safety: point it at a test universe. Use a language code that is not the
// universe's source language. The server rejects a delete of the
// source-language icon, so an accepted upload would replace the live icon.
// The `icon` phase stops when the list already shows an icon for that
// language, because the delete would remove it.
//
// Run with credentials in the repo-root .env (the key needs
// legacy-universe:manage):
// node --env-file-if-exists=.env \
// packages/open-cloud/scripts/probe-game-internationalization-file-field.ts \
// icon de_de
//
// This probe sends a multipart body, and Node and Bun encode those
// differently. Run it under Node and again under Bun
// (`bun --env-file=.env ...`) before you trust a capture.
//
// The script never prints the API key and never writes to the repo. Pipe
// stdout to a file to keep the capture.

import process from "node:process";
import { deflateSync } from "node:zlib";

const apiKey = process.env["ROBLOX_API_KEY"] ?? "";
const universeId = process.env["ROBLOX_TEST_UNIVERSE_ID"] ?? "";
if (apiKey === "" || universeId === "") {
	throw new Error("ROBLOX_API_KEY and ROBLOX_TEST_UNIVERSE_ID are required");
}

const BASE = "https://apis.roblox.com/legacy-game-internationalization/v1";
const ICON_NAMES = ["request.files", "Files", "files", "bogus"];
const THUMBNAIL_NAMES = ["gameThumbnailRequest.files", "Files", "files", "bogus"];
const encoder = new TextEncoder();

interface Capture {
	readonly body: string;
	readonly status: number;
}

interface Request {
	readonly heading: string;
	readonly init?: RequestInit;
	readonly url: string;
}

async function call({ heading, init = {}, url }: Request): Promise<Capture> {
	const headers = new Headers(init.headers);
	headers.set("x-api-key", apiKey);
	const response = await fetch(url, { ...init, headers });
	const body = await response.text();
	const now = new Date();
	console.log(`\n=== ${heading}`);
	console.log(`${init.method ?? "GET"} ${url}`);
	console.log(`at ${now.toISOString()}  status ${response.status}`);
	console.log(`body: ${body.slice(0, 5000)}`);
	return { body, status: response.status };
}

function textField(capture: Capture, name: string): string | undefined {
	let parsed: JSONValue;
	try {
		parsed = JSON.parse(capture.body);
	} catch {
		return undefined;
	}

	const value =
		typeof parsed === "object" && parsed !== null ? Reflect.get(parsed, name) : undefined;
	return typeof value === "string" ? value : undefined;
}

function crc32(bytes: Uint8Array): number {
	let crc = ~0;
	for (const byte of bytes) {
		crc ^= byte;
		for (let bit = 0; bit < 8; bit++) {
			crc = (crc >>> 1) ^ (0xed_b8_83_20 & -(crc & 1));
		}
	}

	return ~crc >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
	const out = new Uint8Array(12 + data.length);
	const view = new DataView(out.buffer);
	view.setUint32(0, data.length);
	out.set(encoder.encode(type), 4);
	out.set(data, 8);
	view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
	return out;
}

function solidPng(width: number, height: number): Uint8Array<ArrayBuffer> {
	const header = new Uint8Array(13);
	const view = new DataView(header.buffer);
	view.setUint32(0, width);
	view.setUint32(4, height);
	header.set([8, 2, 0, 0, 0], 8);
	const stride = 1 + width * 3;
	const pixels = new Uint8Array(height * stride);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			pixels.set([30, 120, 200], y * stride + 1 + x * 3);
		}
	}

	const parts = [
		new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		pngChunk("IHDR", header),
		pngChunk("IDAT", new Uint8Array(deflateSync(pixels))),
		pngChunk("IEND", new Uint8Array()),
	];
	const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
	let offset = 0;
	for (const part of parts) {
		out.set(part, offset);
		offset += part.length;
	}

	return out;
}

/**
 * Builds the upload body the way the builders do: one image part with no
 * explicit filename, so only the part name differs between attempts.
 *
 * @param name - The multipart part name to send.
 * @param png - The image bytes.
 * @returns The multipart body.
 */
function uploadForm(name: string, png: Uint8Array<ArrayBuffer>): FormData {
	const form = new FormData();
	form.append(name, new Blob([png], { type: "image/png" }));
	return form;
}

async function icon(languageCode: string): Promise<void> {
	const iconUrl = `${BASE}/game-icon/games/${universeId}/language-codes/${languageCode}`;
	const listed = await call({
		heading: "list icons",
		url: `${BASE}/game-icon/games/${universeId}`,
	});
	if (listed.status !== 200 || listed.body.includes(`"languageCode":"${languageCode}"`)) {
		throw new Error(`stop: the list failed or already has an icon for ${languageCode}`);
	}

	const png = solidPng(512, 512);
	for (const name of ICON_NAMES) {
		const uploaded = await call({
			heading: `upload icon, part "${name}"`,
			init: { body: uploadForm(name, png), method: "POST" },
			url: iconUrl,
		});
		if (uploaded.status === 200) {
			await call({ heading: "delete icon", init: { method: "DELETE" }, url: iconUrl });
		}
	}
}

async function thumbnail(languageCode: string): Promise<void> {
	const languageUrl = `${BASE}/game-thumbnails/games/${universeId}/language-codes/${languageCode}`;
	const png = solidPng(768, 432);
	for (const name of THUMBNAIL_NAMES) {
		const uploaded = await call({
			heading: `upload thumbnail, part "${name}"`,
			init: { body: uploadForm(name, png), method: "POST" },
			url: `${languageUrl}/image`,
		});
		const imageId = textField(uploaded, "mediaAssetId");
		if (imageId !== undefined && uploaded.status === 200) {
			await call({
				heading: "delete thumbnail",
				init: { method: "DELETE" },
				url: `${languageUrl}/images/${imageId}`,
			});
		}
	}
}

const [phase, languageCode] = process.argv.slice(2);
if (phase === "icon" && languageCode !== undefined) {
	await icon(languageCode);
} else if (phase === "thumbnail" && languageCode !== undefined) {
	await thumbnail(languageCode);
} else {
	throw new Error("usage: icon <languageCode> | thumbnail <languageCode>");
}
