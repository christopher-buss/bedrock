import { sharedConfig, unitProject } from "@bedrock-rbx/bedrock/vitest.shared.ts";

export default { ...sharedConfig, test: { ...sharedConfig.test, projects: [unitProject] } };
