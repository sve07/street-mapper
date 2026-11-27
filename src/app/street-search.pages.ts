let search: ReturnType<typeof import('../../server/search-core.mjs').createSearch> | undefined;

export async function searchStreet(street: string, locality: string, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (!search) {
    const [core, bertem, tervuren] = await Promise.all([
      import('../../server/search-core.mjs'),
      import('../../server/bertem-streets.json'),
      import('../../server/tervuren-streets.json'),
    ]);
    search ??= core.createSearch({ snapshots: { bertem: bertem.default, tervuren: tervuren.default } });
    signal?.throwIfAborted();
  }
  const { status, body } = await search(street, locality);
  signal?.throwIfAborted();
  const data: { streets?: unknown; error?: unknown } = body;
  return { ok: status === 200, data };
}
