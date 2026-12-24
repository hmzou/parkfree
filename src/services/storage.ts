/** Small values kept on this phone. Nothing here throws: storage can be missing (tests) or full. */

interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

const store: KeyValueStore | null = (() => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@react-native-async-storage/async-storage').default;
  } catch {
    return null;
  }
})();

export async function readText(key: string): Promise<string | null> {
  try {
    return (await store?.getItem(key)) ?? null;
  } catch {
    return null;
  }
}

/** False when the value could not be kept. */
export async function writeText(key: string, value: string): Promise<boolean> {
  if (!store) return false;
  try {
    await store.setItem(key, value);
    return true;
  } catch (err) {
    console.warn(`Could not save ${key} on this phone:`, err);
    return false;
  }
}

export async function removeKeys(...keys: string[]): Promise<void> {
  for (const key of keys) {
    try {
      await store?.removeItem(key);
    } catch {
      // Overwritten by the next save
    }
  }
}

export async function readJson(key: string): Promise<unknown> {
  const raw = await readText(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function writeJson(key: string, value: unknown): Promise<boolean> {
  return writeText(key, JSON.stringify(value));
}
