import { fromPartial } from "@total-typescript/shoehorn";

import { describe, it, vi } from "vitest";

import { reportPaidCreates } from "./paid-creates.ts";

const PAID_CREATE = fromPartial<
	NonNullable<Parameters<typeof reportPaidCreates>[1]["state"]["paidCreates"]>[number]
>({});

function report(run: Partial<Parameters<typeof reportPaidCreates>[1]>): Array<string> {
	const logMessage = vi.fn<(message: string) => void>();
	reportPaidCreates(
		{ logMessage },
		{
			config: fromPartial({ environments: {} }),
			environment: "production",
			state: {},
			...run,
		},
	);
	return logMessage.mock.calls.map(([message]) => message);
}

describe(reportPaidCreates, () => {
	it("should write nothing when the Deploy paid for no creates", ({ expect }) => {
		expect.assertions(1);

		expect(report({ state: { paidCreates: [] } })).toStrictEqual([]);
	});

	it("should write nothing when the state records no paid creates", ({ expect }) => {
		expect.assertions(1);

		expect(report({ state: {} })).toStrictEqual([]);
	});

	it("should report the cost against the Spend limit of the Environment", ({ expect }) => {
		expect.assertions(1);

		const lines = report({
			config: fromPartial({ environments: { production: { spendLimit: 500 } } }),
			state: { paidCreates: [PAID_CREATE, PAID_CREATE], robuxSpent: 200 },
		});

		expect(lines).toStrictEqual([
			'2 paid badge creates in "production": 100 Robux each, 200 Robux of the 500 Robux spend limit',
		]);
	});

	it("should report zero Robux when the state records no spend and the Environment no limit", ({
		expect,
	}) => {
		expect.assertions(1);

		const lines = report({ state: { paidCreates: [PAID_CREATE] } });

		expect(lines).toStrictEqual([
			'1 paid badge creates in "production": 0 Robux each, 0 Robux of the 0 Robux spend limit',
		]);
	});
});
