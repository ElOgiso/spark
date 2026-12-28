export async function resolve(specifier, context, next) {
  if (specifier.endsWith("domain/sparkExperience")) {
    return { url: new URL("./sparkExperience.ts", import.meta.url).href, shortCircuit: true };
  }
  if (specifier.startsWith(".") && !/\.[a-z]+$/.test(specifier)) {
    return next(specifier + ".ts", context);
  }
  return next(specifier, context);
}
