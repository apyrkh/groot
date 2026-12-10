export interface Filters {
  hiddenIds: string[];
}
export interface Prefs {
  hiddenIds: string[];
}
export class Store {
  hiddenIds(): string[] {
    return [];
  }
}
export type Shape = {
  hiddenIds: number;
};
export enum Keys {
  hiddenIds = 1,
}
