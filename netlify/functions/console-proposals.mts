// Agent Console proposals (doc 06 §4): list, view, Approve (commit the STORED proposal straight to main with the
// stored baseSha), Reject, and the History view. super_admin at aal2; Approve and Reject also getUser every time.
// Approve also needs a single-use step-up token from auth-stepup.mts (fresh TOTP). No Netlify rate-limit rule here
// (Free plan has 2; doc 07 §7 C7): one approve in flight (status lock) + 10 commits per ET month.
import { makeProposalsHandler, productionConsoleDeps } from "./_lib/console-handlers.mts";
import beatsSchema from "../../config/schemas/beats.schema.json" with { type: "json" };
import outletsSchema from "../../config/schemas/outlets.schema.json" with { type: "json" };
import calendarSchema from "../../config/schemas/calendar.schema.json" with { type: "json" };

const SCHEMAS = { "config/beats.json": beatsSchema, "config/outlets.json": outletsSchema, "config/calendar.json": calendarSchema };

export default makeProposalsHandler(productionConsoleDeps([], SCHEMAS));

export const config = {
  path: [
    "/api/console/proposals",
    "/api/console/proposals/:id",
    "/api/console/proposals/:id/approve",
    "/api/console/proposals/:id/reject",
    "/api/console/history",
  ],
  method: ["GET", "POST"],
};
