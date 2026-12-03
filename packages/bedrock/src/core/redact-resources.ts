/* eslint-disable max-lines -- redaction core: the forward transform (push placeholders) and its inverse (collectRealDisplay, capture real values) share the same layered-precedence resolution; splitting would export the internal resolution helpers across a module boundary for no gain. */
import { createHash } from "node:crypto";

import { asResourceKey, type ResourceKey } from "../types/ids.ts";
import { REDACTED_ICON_PATH } from "./redacted-icon.ts";
import type { ResourceKind, ResourceRealDisplay } from "./resources.ts";
import type {
	BadgeEntry,
	RedactedBadgeOverride,
	RedactedDeveloperProductOverride,
	RedactedEnvironmentOverride,
	RedactedGamePassOverride,
	RedactedPlaceOverride,
	ResolvedConfig,
	ResolvedDeveloperProductEntry,
	ResolvedGamePassEntry,
	ResolvedPlaceEntry,
	ResourceEntry,
} from "./schema.ts";

/** Default placeholder name pushed for a redacted badge. */
export const REDACTED_BADGE_NAME = "Redacted Badge";

/** Default placeholder name pushed for a redacted game-pass. */
export const REDACTED_PASS_NAME = "Redacted Pass";

/**
 * Common prefix used to build the default name pushed for a redacted
 * developer-product. The full default produced by {@link
 * defaultRedactedProductName} is `${REDACTED_PRODUCT_NAME} ${suffix}`, where
 * `suffix` is a 6-hex-char digest of the resource key (see {@link
 * redactedNameSuffix}). The suffix is required because Roblox enforces
 * per-universe uniqueness on developer-product names, so a shared bare
 * placeholder would collide across multiple redacted entries. The prefix
 * avoids the word `Redacted` and the `#` separator because Roblox's
 * text-moderation filter has been observed silently replacing names matching
 * `Redacted Product #<hex>` with `########################`, which then causes
 * downstream `DuplicateProductName` errors when other redacted entries are
 * moderated to the same string.
 */
export const REDACTED_PRODUCT_NAME = "Hidden Product";

/** Default placeholder description pushed for any redacted resource. */
export const REDACTED_DESCRIPTION = "";

/**
 * Default placeholder Robux price pushed for a redacted game-pass or
 * developer-product whose config price is defined. Off-sale resources
 * (`price === undefined`) keep their off-sale state through redaction so a
 * hidden product is never accidentally listed for sale.
 */
export const REDACTED_PRICE = 99_999;

/**
 * Per-resource annotation surfaced in preview output for entries that are
 * redacted in the active environment. `hasRealValueEdits` is true when the
 * pre-redaction merged config carries real display values that diverge from
 * the placeholders bedrock pushes, so the renderer can warn the author that
 * their config edits are intentionally not flowing through to Open Cloud.
 */
export interface RedactionAnnotation {
	/** Resource key the annotation describes. */
	readonly key: ResourceKey;
	/**
	 * True when any real display field differs from the kind's placeholder
	 * default.
	 */
	readonly hasRealValueEdits: boolean;
	/**
	 * Resource kind, so the renderer can format `kind:key` consistently with
	 * op output.
	 */
	readonly kind: ResourceKind;
}

/**
 * Per-resource env-overlay redaction layers, keyed by kind. Each entry maps
 * a resource key to its env-overlay `redacted` value (boolean or per-field
 * override). `selectEnvironment` extracts these from env-overlay entries
 * before the rest of the overlay is merged onto the root, so the
 * env-resource layer can compose field-by-field with the root layer in
 * {@link applyRedaction}.
 */
export interface EnvironmentResourceRedaction {
	/** Per-badge env-overlay redaction values keyed by resource key. */
	readonly badges?: EnvironmentResourceLayer<RedactedBadgeOverride>;
	/** Per-pass env-overlay redaction values keyed by resource key. */
	readonly passes?: EnvironmentResourceLayer<RedactedGamePassOverride>;
	/** Per-place env-overlay redaction values keyed by resource key. */
	readonly places?: EnvironmentResourceLayer<RedactedPlaceOverride>;
	/** Per-product env-overlay redaction values keyed by resource key. */
	readonly products?: EnvironmentResourceLayer<RedactedDeveloperProductOverride>;
}

type RedactionLayer<Override> = boolean | Override | undefined;

type EnvironmentResourceLayer<Override> = Readonly<Record<string, RedactionLayer<Override>>>;

type EnvironmentLevel = boolean | RedactedEnvironmentOverride | undefined;

/**
 * Aggregated redaction layers consumed by {@link applyRedaction}. The
 * `envLevel` layer applies to every redactable resource in the env;
 * `envResource` carries per-resource env-overlay overrides keyed by kind.
 */
interface RedactionInputs {
	/**
	 * Env-level redaction layer. Boolean toggle or cross-kind override object.
	 */
	readonly envLevel?: EnvironmentLevel;
	/** Per-resource env-overlay redaction layers, keyed by kind. */
	readonly envResource?: EnvironmentResourceRedaction;
}

interface RedactedCollections {
	readonly badges: ResolvedConfig["badges"];
	readonly passes: ResolvedConfig["passes"];
	readonly places: ResolvedConfig["places"];
	readonly products: ResolvedConfig["products"];
}

interface ProductRedactionInputs {
	readonly key: string;
	readonly entry: ResolvedDeveloperProductEntry;
	readonly override: RedactedDeveloperProductOverride;
}

interface ResolvedEntry<Entry, Override> {
	readonly key: string;
	readonly entry: Entry;
	readonly override: Override | undefined;
}

const PASS_PRODUCT_ENV_FIELDS = [
	"description",
	"icon",
	"name",
	"price",
] as const satisfies ReadonlyArray<keyof RedactedEnvironmentOverride>;

const BADGE_ENV_FIELDS = ["description", "icon", "name"] as const satisfies ReadonlyArray<
	keyof RedactedEnvironmentOverride
>;

const PLACE_ENV_FIELDS = ["description", "displayName", "icon"] as const satisfies ReadonlyArray<
	keyof RedactedEnvironmentOverride
>;

/**
 * The display fields redaction writes over an entry.
 */
export interface RedactedFields {
	/** Placeholder name. */
	readonly name: string;
	/** Placeholder description. */
	readonly description: string;
	/** Placeholder icon path. */
	readonly icon: Record<"en-us", string>;
	/** Placeholder price; absent for an off-sale entry. */
	readonly price?: number;
}

interface RedactCollectionInputs<Entry, Override> {
	readonly collection: Readonly<Record<string, ResourceEntry<Entry>>> | undefined;
	readonly environmentForKind: RedactionLayer<Override>;
	readonly envResource: EnvironmentResourceLayer<Override> | undefined;
	readonly redact: (item: { entry: Entry; key: string; override: Override }) => Entry;
}

interface RedactKindInputs<Entry, Override> {
	readonly collection: Readonly<Record<string, ResourceEntry<Entry>>> | undefined;
	readonly envLevel: EnvironmentLevel;
	readonly envResource: EnvironmentResourceLayer<Override> | undefined;
}

/**
 * Mutable accumulator for the real display fields captured for one resource.
 * Built up field-by-field, then frozen into the immutable
 * {@link ResourceRealDisplay} returned to callers.
 */
interface MutableRealDisplay {
	name?: string;
	description?: string;
	displayName?: string;
	price?: number;
}

interface CollectRealInputs<Entry, Override> {
	readonly collection: Readonly<Record<string, ResourceEntry<Entry>>> | undefined;
	readonly environmentLevel: EnvironmentLevel;
	readonly environmentResource: EnvironmentResourceLayer<Override> | undefined;
	readonly result: Record<string, ResourceRealDisplay>;
}

/**
 * Six-character lowercase hex digest of `SHA-256(key)`, used as the
 * disambiguating suffix on a redacted developer-product's default `name`.
 * Stable across config edits (driven only by the bedrock resource key, not
 * declaration order) and opaque to a Roblox player browsing the marketplace. A
 * natural collision is caught before any apply-side driver I/O by
 * `detectProductNameCollision`.
 *
 * @param key - Bedrock resource key for the developer product being redacted.
 * @returns The first six lowercase hex characters of the SHA-256 digest of `key`.
 */
export function redactedNameSuffix(key: string): string {
	return createHash("sha256").update(key).digest("hex").slice(0, 6);
}

/**
 * Default redacted name for a developer product with the given resource key.
 * Combines {@link REDACTED_PRODUCT_NAME} with {@link redactedNameSuffix} so
 * each redacted entry resolves to a unique value the upstream API will accept.
 *
 * @param key - Bedrock resource key for the developer product being redacted.
 * @returns The placeholder name pushed to Roblox for this product.
 */
export function defaultRedactedProductName(key: string): string {
	return `${REDACTED_PRODUCT_NAME} ${redactedNameSuffix(key)}`;
}

/**
 * Pure transform that substitutes bedrock-supplied placeholder content for
 * every resource whose effective redaction state is truthy. Three layers
 * compose field-by-field per resource: env-resource (most-specific, from
 * `inputs.envResource`), root-resource (the `redacted` field on the
 * passed-in entry), and env-level (least-specific, `inputs.envLevel`).
 * The first non-undefined value sets state (`false` carves out); object
 * layers then contribute fields with the most-specific layer winning per
 * field, and bedrock defaults fill any field nobody set. Runs between
 * env-overlay merge and display-name prefix render so the rest of the
 * pipeline (flatten, normalize, diff, apply) operates on already-redacted
 * values and needs no special-case redaction logic.
 *
 * @param config - Post-merge `ResolvedConfig` produced by `selectEnvironment`.
 * @param inputs - Aggregated redaction layers. Omit to skip redaction
 *   entirely. See {@link RedactionInputs} for the shape.
 * @returns A `ResolvedConfig` whose redacted entries carry placeholder
 *   values; non-redacted entries pass through verbatim, and the input is
 *   not mutated.
 */
export function applyRedaction(config: ResolvedConfig, inputs?: RedactionInputs): ResolvedConfig {
	const { badges, passes, places, products } = redactEveryKind(config, inputs);

	if (
		badges === config.badges &&
		passes === config.passes &&
		places === config.places &&
		products === config.products
	) {
		return config;
	}

	return {
		...config,
		...(badges === undefined ? {} : { badges }),
		...(passes === undefined ? {} : { passes }),
		...(places === undefined ? {} : { places }),
		...(products === undefined ? {} : { products }),
	};
}

/**
 * Inspect the pre-redaction merged config and produce one annotation per
 * resource flagged `redacted: true` at either the root entry or its
 * env-overlay counterpart. Callers thread the result into plan output so
 * authors can see which resources are redacted in the active environment
 * and whether their real-value edits are being suppressed.
 *
 * Operates on the pre-redaction view because the post-redaction config no
 * longer carries the real `name`/`description`/`icon` values needed to
 * detect divergence from the placeholder defaults.
 *
 * @param merged - `ResolvedConfig` produced by environment overlay merge,
 *   before `applyRedaction` has substituted placeholders.
 * @param environmentResource - Per-kind env-overlay redaction layers
 *   extracted from the active env entry. Omit when the caller has no
 *   env-overlay layer.
 * @returns Zero or more annotations, one per redacted resource. Empty when
 *   the config declares no redacted resources.
 */
// eslint-disable-next-line flawless/max-lines-per-function -- badges, game passes and developer products share one public annotation boundary
export function collectRedactionAnnotations(
	merged: ResolvedConfig,
	environmentResource?: EnvironmentResourceRedaction,
): ReadonlyArray<RedactionAnnotation> {
	const badges = Object.entries(merged.badges ?? {}).flatMap(
		([key, entry]): Array<RedactionAnnotation> => {
			if (
				"retired" in entry ||
				(entry.redacted !== true && environmentResource?.badges?.[key] !== true)
			) {
				return [];
			}

			return [
				{
					key: asResourceKey(key),
					hasRealValueEdits: badgeHasRealValueEdits(entry),
					kind: "badge",
				},
			];
		},
	);
	const passes = Object.entries(merged.passes ?? {}).flatMap(
		([key, entry]): Array<RedactionAnnotation> => {
			if (
				"retired" in entry ||
				(entry.redacted !== true && environmentResource?.passes?.[key] !== true)
			) {
				return [];
			}

			return [
				{
					key: asResourceKey(key),
					hasRealValueEdits: passHasRealValueEdits(entry),
					kind: "gamePass",
				},
			];
		},
	);
	const products = Object.entries(merged.products ?? {}).flatMap(
		([key, entry]): Array<RedactionAnnotation> => {
			if (
				"retired" in entry ||
				(entry.redacted !== true && environmentResource?.products?.[key] !== true)
			) {
				return [];
			}

			return [
				{
					key: asResourceKey(key),
					hasRealValueEdits: productHasRealValueEdits(key, entry),
					kind: "developerProduct",
				},
			];
		},
	);

	return [...badges, ...passes, ...products];
}

/**
 * Derive the real (pre-redaction) display values that redaction hid, keyed by
 * the same `kind:key` composite the diff and state merge use. For every
 * resource whose effective redaction state is truthy, captures each redactable
 * scalar field whose real value diverges from the placeholder bedrock pushes;
 * a field whose real value already equals the pushed value (e.g. An override
 * that restates the real value, or a place `displayName` preserved by default)
 * is omitted, and a non-redacted resource contributes nothing. `icon` is never
 * captured — its actionable value is the asset ID in `outputs`, not the config
 * path. The redaction state and per-field overrides are resolved with the same
 * layered precedence {@link applyRedaction} uses, so the two stay in lockstep.
 *
 * The result is persisted in a diff-ignored sibling of the state file so a
 * codegen emitter can recover the real values without the diff path ever
 * seeing them. Operates on the pre-redaction merged config, the only view that
 * still carries the real values.
 *
 * @param merged - Post-merge, pre-redaction `ResolvedConfig` (the same input
 *   {@link applyRedaction} and {@link collectRedactionAnnotations} consume).
 * @param inputs - Aggregated redaction layers. Omit to resolve redaction from
 *   the per-resource `redacted` fields alone. See {@link RedactionInputs}.
 * @returns A map of `kind:key` to the real display fields that were hidden;
 *   empty when no resource hides any field.
 */
export function collectRealDisplay(
	merged: ResolvedConfig,
	inputs?: RedactionInputs,
): Readonly<Record<string, ResourceRealDisplay>> {
	const environmentLevel = inputs?.envLevel;
	const environmentResource = inputs?.envResource;
	const result: Record<string, ResourceRealDisplay> = {};

	collectBadgesReal({
		collection: merged.badges,
		environmentLevel,
		environmentResource: environmentResource?.badges,
		result,
	});
	collectPassesReal({
		collection: merged.passes,
		environmentLevel,
		environmentResource: environmentResource?.passes,
		result,
	});
	collectProductsReal({
		collection: merged.products,
		environmentLevel,
		environmentResource: environmentResource?.products,
		result,
	});
	collectPlacesReal({
		collection: merged.places,
		environmentLevel,
		environmentResource: environmentResource?.places,
		result,
	});

	return result;
}

/**
 * The override an Environment's own `redacted` setting gives a badge, game
 * pass or developer product that has no `redacted` field of its own.
 *
 * @param environmentLevel - The Environment's `redacted` setting.
 * @returns The override fields (empty for `true`), or `undefined` when the
 *   Environment does not redact.
 */
export function environmentOverride(
	environmentLevel: EnvironmentLevel,
): Pick<RedactedEnvironmentOverride, "description" | "icon" | "name" | "price"> | undefined {
	return resolveEffectiveOverride([
		pickEnvironmentFields(environmentLevel, PASS_PRODUCT_ENV_FIELDS),
	]);
}

/**
 * The placeholders an Environment's own `redacted` setting gives a new
 * badge, game pass or developer product that has no `redacted` field of
 * its own.
 *
 * @param environmentLevel - The Environment's `redacted` setting.
 * @param entry - Kind and Key of the entry, and whether it has a price.
 * @returns The placeholder fields, or `undefined` when the Environment does
 *   not redact.
 */
export function environmentPlaceholders(
	environmentLevel: EnvironmentLevel,
	{
		key,
		kind,
		priced,
	}: {
		readonly key: string;
		readonly kind: "badge" | "developerProduct" | "gamePass";
		readonly priced: boolean;
	},
): RedactedFields | undefined {
	const override = environmentOverride(environmentLevel);
	if (override === undefined) {
		return undefined;
	}

	const names = {
		badge: REDACTED_BADGE_NAME,
		developerProduct: defaultRedactedProductName(key),
		gamePass: REDACTED_PASS_NAME,
	};
	return placeholders({ name: names[kind], override, priced });
}

/**
 * The effective redaction of one place, from its Environment overlay entry,
 * its root entry and its Environment's own `redacted` setting, most
 * specific first.
 *
 * @param environmentLevel - The Environment's `redacted` setting.
 * @param entry - The `redacted` field of the place's overlay and root entry.
 * @returns The effective override, or `undefined` when the place is not
 *   redacted.
 */
export function placeOverride(
	environmentLevel: EnvironmentLevel,
	{
		overlay,
		root,
	}: {
		readonly overlay: RedactionLayer<RedactedPlaceOverride>;
		readonly root: RedactionLayer<RedactedPlaceOverride>;
	},
): RedactedPlaceOverride | undefined {
	return resolveEffectiveOverride<RedactedPlaceOverride>([
		overlay,
		root,
		pickEnvironmentFields(environmentLevel, PLACE_ENV_FIELDS),
	]);
}

function pickEnvironmentFields<Field extends keyof RedactedEnvironmentOverride>(
	environmentLevel: EnvironmentLevel,
	fields: ReadonlyArray<Field>,
): RedactionLayer<Pick<RedactedEnvironmentOverride, Field>>;
/**
 * Builds the projection over the whole override shape, where every field is
 * optional and an empty accumulator type-checks. The overload above narrows
 * the result to the picked keys for callers; TypeScript defers `Pick` over an
 * unresolved `Field` and cannot check the accumulator against it.
 *
 * @param environmentLevel - The environment-level redaction layer.
 * @param fields - The override keys to project.
 * @returns The projected layer.
 */
function pickEnvironmentFields(
	environmentLevel: EnvironmentLevel,
	fields: ReadonlyArray<keyof RedactedEnvironmentOverride>,
): RedactionLayer<RedactedEnvironmentOverride> {
	if (environmentLevel === undefined || typeof environmentLevel === "boolean") {
		return environmentLevel;
	}

	const picked: RedactedEnvironmentOverride = {};
	for (const field of fields) {
		Object.assign(picked, { [field]: environmentLevel[field] });
	}

	return picked;
}

/**
 * Walk redaction layers most-specific to least-specific and produce the
 * effective per-field override for one resource. Returns `undefined` when the
 * resource is not redacted; returns a (possibly empty) object when it is.
 * State step: the first non-undefined layer sets state -- `false` carves out,
 * `true` or object enables. Fields step: walk every object layer in the same
 * order, taking the first value per field. A field's value may itself be
 * `undefined` (the env-level projection produced by {@link
 * pickEnvironmentFields} includes every projected key, even when the env
 * override left it absent); downstream per-kind redact functions collapse
 * those back to bedrock placeholder defaults via `??`.
 *
 * @template Override - Per-kind override type the resource accepts.
 * @param layers - Layers ordered most-specific (index 0) to least-specific.
 * @returns The effective override, or `undefined` when not redacted.
 */
function resolveEffectiveOverride<Override extends object>(
	layers: ReadonlyArray<RedactionLayer<Override>>,
): Override | undefined;
/**
 * Needs no knowledge of `Override` beyond it being an object: it copies
 * whichever fields the layers carry, most-specific first. Declaring the
 * implementation over `object` lets those field copies type-check, while the
 * overload above keeps the precise type callers rely on.
 *
 * @param layers - Redaction layers, most specific first.
 * @returns The effective override, or `undefined` when not redacted.
 */
function resolveEffectiveOverride(
	layers: ReadonlyArray<RedactionLayer<object>>,
): object | undefined {
	const firstNonUndefined = layers.find((layer) => layer !== undefined);
	if (firstNonUndefined === undefined || firstNonUndefined === false) {
		return undefined;
	}

	const effective: Record<string, unknown> = {};
	for (const layer of layers) {
		if (typeof layer !== "object") {
			continue;
		}

		for (const [field, value] of Object.entries(layer)) {
			if (!(field in effective)) {
				effective[field] = value;
			}
		}
	}

	return effective;
}

function resolveEntries<
	Entry extends { readonly redacted?: RedactionLayer<Override> },
	Override extends object,
>({
	collection,
	environmentForKind,
	envResource,
}: {
	readonly collection: Readonly<Record<string, ResourceEntry<Entry>>>;
	readonly environmentForKind: RedactionLayer<Override>;
	readonly envResource: EnvironmentResourceLayer<Override> | undefined;
}): ReadonlyArray<ResolvedEntry<Entry, Override>> {
	return Object.entries(collection).flatMap(([key, entry]) => {
		if ("retired" in entry) {
			return [];
		}

		return [
			{
				key,
				entry,
				override: resolveEffectiveOverride<Override>([
					envResource?.[key],
					entry.redacted,
					environmentForKind,
				]),
			},
		];
	});
}

function redactCollection<
	Entry extends { readonly redacted?: RedactionLayer<Override> },
	Override extends object,
>({
	collection,
	environmentForKind,
	envResource,
	redact,
}: RedactCollectionInputs<Entry, Override>):
	| Readonly<Record<string, ResourceEntry<Entry>>>
	| undefined {
	if (collection === undefined) {
		return undefined;
	}

	const resolved = resolveEntries<Entry, Override>({
		collection,
		environmentForKind,
		envResource,
	});

	if (resolved.every((item) => item.override === undefined)) {
		return collection;
	}

	const redacted = new Map(
		resolved.map((item) => [
			item.key,
			item.override === undefined
				? item.entry
				: redact({ key: item.key, entry: item.entry, override: item.override }),
		]),
	);
	return Object.fromEntries(
		Object.entries(collection).map(([key, entry]) => [key, redacted.get(key) ?? entry]),
	);
}

/**
 * The placeholder fields a redacted badge, game pass or developer product
 * gets: the override's value per field, else the default.
 *
 * @param inputs - The default name, the effective override, and whether the
 *   entry has a price.
 * @returns The fields to write over the entry.
 */
function placeholders({
	name,
	override,
	priced,
}: {
	readonly name: string;
	readonly override: Pick<RedactedEnvironmentOverride, "description" | "icon" | "name" | "price">;
	readonly priced: boolean;
}): RedactedFields {
	return {
		name: override.name ?? name,
		description: override.description ?? REDACTED_DESCRIPTION,
		icon: override.icon ?? { "en-us": REDACTED_ICON_PATH },
		...(priced ? { price: override.price ?? REDACTED_PRICE } : {}),
	};
}

function redactBadge(entry: BadgeEntry, override: RedactedBadgeOverride): BadgeEntry {
	return { ...entry, ...placeholders({ name: REDACTED_BADGE_NAME, override, priced: false }) };
}

function redactBadges({
	collection,
	envLevel,
	envResource,
}: RedactKindInputs<BadgeEntry, RedactedBadgeOverride>): ResolvedConfig["badges"] {
	return redactCollection<BadgeEntry, RedactedBadgeOverride>({
		collection,
		environmentForKind: pickEnvironmentFields(envLevel, BADGE_ENV_FIELDS),
		envResource,
		redact: (item) => redactBadge(item.entry, item.override),
	});
}

function redactPass(
	entry: ResolvedGamePassEntry,
	override: RedactedGamePassOverride,
): ResolvedGamePassEntry {
	return {
		...entry,
		...placeholders({
			name: REDACTED_PASS_NAME,
			override,
			priced: entry.price !== undefined,
		}),
	};
}

function redactPasses({
	collection,
	envLevel,
	envResource,
}: RedactKindInputs<ResolvedGamePassEntry, RedactedGamePassOverride>): ResolvedConfig["passes"] {
	return redactCollection<ResolvedGamePassEntry, RedactedGamePassOverride>({
		collection,
		environmentForKind: pickEnvironmentFields(envLevel, PASS_PRODUCT_ENV_FIELDS),
		envResource,
		redact: (item) => redactPass(item.entry, item.override),
	});
}

function redactPlace(
	entry: ResolvedPlaceEntry,
	override: RedactedPlaceOverride,
): ResolvedPlaceEntry {
	return {
		...entry,
		description: override.description ?? REDACTED_DESCRIPTION,
		displayName: override.displayName ?? entry.displayName,
		...(entry.icon === undefined
			? {}
			: { icon: override.icon ?? { "en-us": REDACTED_ICON_PATH } }),
	};
}

function redactPlaces({
	collection,
	envLevel,
	envResource,
}: RedactKindInputs<ResolvedPlaceEntry, RedactedPlaceOverride>): ResolvedConfig["places"] {
	return redactCollection<ResolvedPlaceEntry, RedactedPlaceOverride>({
		collection,
		environmentForKind: pickEnvironmentFields(envLevel, PLACE_ENV_FIELDS),
		envResource,
		redact: (item) => redactPlace(item.entry, item.override),
	});
}

function redactProduct({
	key,
	entry,
	override,
}: ProductRedactionInputs): ResolvedDeveloperProductEntry {
	return {
		...entry,
		...placeholders({
			name: defaultRedactedProductName(key),
			override,
			priced: entry.price !== undefined,
		}),
	};
}

function redactProducts({
	collection,
	envLevel,
	envResource,
}: RedactKindInputs<
	ResolvedDeveloperProductEntry,
	RedactedDeveloperProductOverride
>): ResolvedConfig["products"] {
	return redactCollection<ResolvedDeveloperProductEntry, RedactedDeveloperProductOverride>({
		collection,
		environmentForKind: pickEnvironmentFields(envLevel, PASS_PRODUCT_ENV_FIELDS),
		envResource,
		redact: redactProduct,
	});
}

function redactEveryKind(
	config: ResolvedConfig,
	inputs: RedactionInputs | undefined,
): RedactedCollections {
	const environmentLevel = inputs?.envLevel;
	const environmentResource = inputs?.envResource;

	return {
		badges: redactBadges({
			collection: config.badges,
			envLevel: environmentLevel,
			envResource: environmentResource?.badges,
		}),
		passes: redactPasses({
			collection: config.passes,
			envLevel: environmentLevel,
			envResource: environmentResource?.passes,
		}),
		places: redactPlaces({
			collection: config.places,
			envLevel: environmentLevel,
			envResource: environmentResource?.places,
		}),
		products: redactProducts({
			collection: config.products,
			envLevel: environmentLevel,
			envResource: environmentResource?.products,
		}),
	};
}

function badgeHasRealValueEdits(entry: BadgeEntry): boolean {
	return (
		entry.name !== REDACTED_BADGE_NAME ||
		entry.description !== REDACTED_DESCRIPTION ||
		(entry.icon !== undefined && entry.icon["en-us"] !== REDACTED_ICON_PATH)
	);
}

function passHasRealValueEdits(entry: ResolvedGamePassEntry): boolean {
	return (
		entry.name !== REDACTED_PASS_NAME ||
		entry.description !== REDACTED_DESCRIPTION ||
		(entry.icon !== undefined && entry.icon["en-us"] !== REDACTED_ICON_PATH) ||
		(entry.price !== undefined && entry.price !== REDACTED_PRICE)
	);
}

function productHasRealValueEdits(key: string, entry: ResolvedDeveloperProductEntry): boolean {
	// A redacted product's `name` is a placeholder when it equals either the
	// suffixed default for this key (what `applyRedaction` synthesizes) or
	// the bare `REDACTED_PRODUCT_NAME` constant (what an author may have
	// hand-typed). Any other value, including `Hidden Product Deluxe` or a
	// suffix that doesn't match this key's hash, is treated as a real edit.
	const isPlaceholderName =
		entry.name === defaultRedactedProductName(key) || entry.name === REDACTED_PRODUCT_NAME;
	return (
		!isPlaceholderName ||
		entry.description !== REDACTED_DESCRIPTION ||
		(entry.icon !== undefined && entry.icon["en-us"] !== REDACTED_ICON_PATH) ||
		(entry.price !== undefined && entry.price !== REDACTED_PRICE)
	);
}

function captureNameDescriptionPrice({
	defaultName,
	entry,
	override,
}: {
	readonly defaultName: string;
	readonly entry: { description: string; name: string; price?: number | undefined };
	readonly override: {
		description?: string | undefined;
		name?: string | undefined;
		price?: number | undefined;
	};
}): ResourceRealDisplay | undefined {
	const captured: MutableRealDisplay = {};
	if (entry.name !== (override.name ?? defaultName)) {
		captured.name = entry.name;
	}

	if (entry.description !== (override.description ?? REDACTED_DESCRIPTION)) {
		captured.description = entry.description;
	}

	if (entry.price !== undefined && entry.price !== (override.price ?? REDACTED_PRICE)) {
		captured.price = entry.price;
	}

	return Object.keys(captured).length > 0 ? captured : undefined;
}

function collectBadgesReal({
	collection,
	environmentLevel,
	environmentResource,
	result,
}: CollectRealInputs<BadgeEntry, RedactedBadgeOverride>): void {
	if (collection === undefined) {
		return;
	}

	const resolved = resolveEntries<BadgeEntry, RedactedBadgeOverride>({
		collection,
		environmentForKind: pickEnvironmentFields(environmentLevel, BADGE_ENV_FIELDS),
		envResource: environmentResource,
	});
	for (const { key, entry, override } of resolved) {
		if (override === undefined) {
			continue;
		}

		const captured = captureNameDescriptionPrice({
			defaultName: REDACTED_BADGE_NAME,
			entry,
			override,
		});
		if (captured !== undefined) {
			result[`badge:${key}`] = captured;
		}
	}
}

function collectPassesReal({
	collection,
	environmentLevel,
	environmentResource,
	result,
}: CollectRealInputs<ResolvedGamePassEntry, RedactedGamePassOverride>): void {
	if (collection === undefined) {
		return;
	}

	const resolved = resolveEntries<ResolvedGamePassEntry, RedactedGamePassOverride>({
		collection,
		environmentForKind: pickEnvironmentFields(environmentLevel, PASS_PRODUCT_ENV_FIELDS),
		envResource: environmentResource,
	});
	for (const { key, entry, override } of resolved) {
		if (override === undefined) {
			continue;
		}

		const captured = captureNameDescriptionPrice({
			defaultName: REDACTED_PASS_NAME,
			entry,
			override,
		});
		if (captured !== undefined) {
			result[`gamePass:${key}`] = captured;
		}
	}
}

function collectProductsReal({
	collection,
	environmentLevel,
	environmentResource,
	result,
}: CollectRealInputs<ResolvedDeveloperProductEntry, RedactedDeveloperProductOverride>): void {
	if (collection === undefined) {
		return;
	}

	const resolved = resolveEntries<
		ResolvedDeveloperProductEntry,
		RedactedDeveloperProductOverride
	>({
		collection,
		environmentForKind: pickEnvironmentFields(environmentLevel, PASS_PRODUCT_ENV_FIELDS),
		envResource: environmentResource,
	});
	for (const { key, entry, override } of resolved) {
		if (override === undefined) {
			continue;
		}

		const captured = captureNameDescriptionPrice({
			defaultName: defaultRedactedProductName(key),
			entry,
			override,
		});
		if (captured !== undefined) {
			result[`developerProduct:${key}`] = captured;
		}
	}
}

function capturePlaceReal(
	entry: ResolvedPlaceEntry,
	override: RedactedPlaceOverride,
): ResourceRealDisplay | undefined {
	const captured: MutableRealDisplay = {};
	if (
		entry.description !== undefined &&
		entry.description !== (override.description ?? REDACTED_DESCRIPTION)
	) {
		captured.description = entry.description;
	}

	if (
		entry.displayName !== undefined &&
		entry.displayName !== (override.displayName ?? entry.displayName)
	) {
		captured.displayName = entry.displayName;
	}

	return Object.keys(captured).length > 0 ? captured : undefined;
}

function collectPlacesReal({
	collection,
	environmentLevel,
	environmentResource,
	result,
}: CollectRealInputs<ResolvedPlaceEntry, RedactedPlaceOverride>): void {
	if (collection === undefined) {
		return;
	}

	const resolved = resolveEntries<ResolvedPlaceEntry, RedactedPlaceOverride>({
		collection,
		environmentForKind: pickEnvironmentFields(environmentLevel, PLACE_ENV_FIELDS),
		envResource: environmentResource,
	});
	for (const { key, entry, override } of resolved) {
		if (override === undefined) {
			continue;
		}

		const captured = capturePlaceReal(entry, override);
		if (captured !== undefined) {
			result[`place:${key}`] = captured;
		}
	}
}
