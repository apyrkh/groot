import type { Filters } from "./b";

export function hiddenIds(filters: Filters): string[] {
  return filters.hiddenIds;
}
