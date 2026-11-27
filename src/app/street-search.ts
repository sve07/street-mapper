export async function searchStreet(street: string, locality: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ street, locality });
  const response = await fetch(`/api/streets?${params}`, { signal });
  const data: { streets?: unknown; error?: unknown } | null = await response.json();
  return { ok: response.ok, data };
}
