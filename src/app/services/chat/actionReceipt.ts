/** A saved action receipt must be an actual database result under the same active scope. */
export async function awaitScopedReceipt<T extends { id: string }>(
  currentScope: () => boolean,
  persist: () => Promise<T | null | undefined>,
): Promise<T | null> {
  if (!currentScope()) return null;
  try {
    const result = await persist();
    if (!currentScope() || !result?.id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(result.id)) return null;
    return result;
  } catch {
    return null;
  }
}
