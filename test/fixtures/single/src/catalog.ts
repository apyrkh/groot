export interface CatalogEntry {
  name: string;
}
export function findCatalogEntry(entries: CatalogEntry[], name: string): CatalogEntry | undefined {
  return entries.find((e) => e.name === name);
}
