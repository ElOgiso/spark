export const control = { configured: true, client: null };
export function isSupabaseConfigured() { return control.configured; }
export function getSupabaseClient() { return control.client; }
