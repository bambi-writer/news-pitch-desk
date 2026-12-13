// Tracks in-memory work that sign-out would discard (a draft on screen, text typed in chat). Never persisted.
const keys = new Set();
export const setUnsaved = (key, on) => { if (on) keys.add(key); else keys.delete(key); };
export const hasUnsaved = () => keys.size > 0;
