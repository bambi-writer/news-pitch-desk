// The one place the front end reaches the server: authFetch (Garnet, src/auth/session.js) adds the Bearer token.
import { authFetch } from "./auth/session.js";
import { createApi } from "./lib/api-core.js";
export { ApiError, isAiPaused, isBudgetUsed } from "./lib/api-core.js";
export const api = createApi(authFetch);
