// GET /api/console/agents: the public-safe agent cards (Ruby B6: name, displayName, model, modelId, personality,
// knowledgeFolder only). super_admin at aal2. The system prompts stay in this server-only bundle.
import agentsIndex from "./_lib/agents.generated.json" with { type: "json" };
import { makeAgentsHandler, productionConsoleDeps } from "./_lib/console-handlers.mts";

export default makeAgentsHandler(productionConsoleDeps((agentsIndex as any).agents, {}));

export const config = { path: "/api/console/agents", method: ["GET"] };
