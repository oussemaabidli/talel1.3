export type PageState = { page: number; limit: number; total: number; totalPages: number };

export function buildSellerListUrl(path: string, page: number, limit: number, filters: Record<string, string | undefined> = {}): string {
  const query = new URLSearchParams({ page: String(page), limit: String(limit) });
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value.trim() !== '') query.set(key, value.trim());
  }
  return `${path}?${query.toString()}`;
}

export function firstPageAfterFilterChange<T extends object>(filters: T): { page: 1; filters: T } {
  return { page: 1, filters };
}

export function pageRange({ page, limit, total }: PageState): { first: number; last: number } {
  if (total <= 0) return { first: 0, last: 0 };
  return { first: (page - 1) * limit + 1, last: Math.min(page * limit, total) };
}

export type SectionResult<T> = { status: 'success'; data: T } | { status: 'error'; error: unknown };

export async function loadSection<T>(loader: () => Promise<T>): Promise<SectionResult<T>> {
  try {
    return { status: 'success', data: await loader() };
  } catch (error) {
    return { status: 'error', error };
  }
}
