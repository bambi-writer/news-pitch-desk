// Entry point of the lazy Agent Console bundle (public/console.js). The main bundle passes its own api, stepUp and
// status helpers through ctx, so supabase-js and the auth session are never duplicated here.
export { renderAgents, renderChat, renderProposal, renderHistory } from "./agents.js";
