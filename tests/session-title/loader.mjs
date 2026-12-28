export async function resolve(specifier, context, next) {
  if (specifier.endsWith("supabaseClient")) {
    return { url: new URL("./supabase-stub.mjs", import.meta.url).href, shortCircuit: true };
  }
  if (specifier.startsWith(".") && !/\.[a-z]+$/.test(specifier)) {
    return next(specifier + ".ts", context);
  }
  return next(specifier, context);
}
