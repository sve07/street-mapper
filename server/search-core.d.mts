export function createSearch(options: {
  snapshots: Record<string, { name: string }[]>;
}): (street: string, locality: string) => Promise<{
  status: number;
  body: { streets: unknown[] } | { error: string };
}>;
