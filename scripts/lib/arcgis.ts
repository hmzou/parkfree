/** Reads whole layers from the City of Ottawa's map server, or fails: half a layer would make a map with holes. */
const PAGE_SIZE = 1000;
const TIMEOUT_MS = 60_000;
const ATTEMPTS = 4;

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Tries again a few times: city servers have short outages. */
export async function fetchJson(url: string): Promise<any> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const json = await response.json();
      // This server reports its errors with status 200
      if (json.error) throw new Error(json.error.message ?? 'server error');
      return json;
    } catch (err) {
      if (attempt >= ATTEMPTS) throw new Error(`${(err as Error).message}: ${url}`);
      await sleep(5_000 * attempt);
    }
  }
}

export interface LayerQuery {
  where?: string;
  /** Output property → field on the server */
  fields: Record<string, string>;
  /** Drops points that move a line by less than this many degrees */
  tolerance?: number;
}

export async function fetchLayer(layer: string, { where = '1=1', fields, tolerance }: LayerQuery): Promise<GeoJSON.Feature[]> {
  const query = (params: Record<string, string>) => fetchJson(`${layer}/query?${new URLSearchParams({ where, ...params })}`);
  const { count } = await query({ returnCountOnly: 'true', f: 'json' });
  if (!(count > 0)) throw new Error(`No features: ${layer} where ${where}`);

  const features: GeoJSON.Feature[] = [];
  while (features.length < count) {
    const page = await query({
      outFields: Object.values(fields).join(',') || 'OBJECTID',
      outSR: '4326',
      geometryPrecision: '5',
      ...(count > PAGE_SIZE ? { orderByFields: 'OBJECTID', resultOffset: String(features.length), resultRecordCount: String(PAGE_SIZE) } : null),
      ...(tolerance ? { maxAllowableOffset: String(tolerance) } : null),
      f: 'geojson',
    });
    if (!page.features?.length) throw new Error(`Only ${features.length} of ${count} features: ${layer}`);
    features.push(...page.features);
  }

  return features.filter(feature => feature.geometry).map(({ geometry, properties }) => {
    const kept: Record<string, string | number> = {};
    for (const [name, field] of Object.entries(fields)) {
      const value = properties?.[field];
      if (value !== null && value !== undefined && value !== '') kept[name] = value;
    }
    return { type: 'Feature', geometry, properties: kept };
  });
}
