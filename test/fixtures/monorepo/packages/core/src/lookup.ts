export interface TokenTable {
  size: number;
}
export function lookupToken(table: TokenTable, id: string): number {
  return id.length + table.size;
}
export class TokenCache {
  hits = 0;
  get(id: string): number {
    this.hits += 1;
    return id.length;
  }
}
export type TokenId = string;
