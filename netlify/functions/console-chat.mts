// POST /api/console/chat: streams one agent reply (SSE) and runs the read_file / propose_change tool loop.
// A proposal is only STORED; nothing here can commit. super_admin at aal2, getUser at most every 5 min (B17),
// kill switch, one chat in flight per session, shared daily AI budget (chat stops at 80%, A11).
// Netlify rate-limit rule 2 of 2 (Free plan): ~20 requests/min per IP. Rule 1 is in auth-stepup.mts (A13).
import agentsIndex from "./_lib/agents.generated.json" with { type: "json" };
import { makeChatHandler, productionConsoleDeps } from "./_lib/console-handlers.mts";
import beatsSchema from "../../config/schemas/beats.schema.json" with { type: "json" };
import outletsSchema from "../../config/schemas/outlets.schema.json" with { type: "json" };
import calendarSchema from "../../config/schemas/calendar.schema.json" with { type: "json" };

const SCHEMAS = { "config/beats.json": beatsSchema, "config/outlets.json": outletsSchema, "config/calendar.json": calendarSchema };

export default makeChatHandler(productionConsoleDeps((agentsIndex as any).agents, SCHEMAS));

export const config = {
  path: "/api/console/chat",
  method: ["POST"],
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
