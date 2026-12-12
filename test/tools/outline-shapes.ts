/** A TS file with every declaration kind `outline` labels. Written into a fixture copy. */
export const SHAPES = `import { add } from "./math";

export interface ParseOptions {
  strict?: boolean;
}
export type Config = { a: number } | string;
export enum Color {
  Red,
  Green,
}
export const LIMIT = 10;
let counter = 0;
export function parseConfig(raw: string): Config {
  const inner = () => raw;
  function helper() {}
  return inner();
}
export const arrow = (x: number) => x + add(1, 2);
export class ConfigError extends Error {
  static count = 0;
  constructor(public msg: string) {
    super(msg);
  }
  format(): string {
    return this.msg;
  }
}
export namespace NS {
  export const z = 1;
}
export const doubled = [1, 2].map((x) => plus(x, x));
import {
  add as plus,
} from "./math";
export class Handlers {
  onClick = (e: number) => {
    const target = e;
    return target;
  };
  get size(): number {
    return 1;
  }
}
`;

/** Stand-in for React's hooks, so the TSX fixture type-checks without a dependency. */
export const REACT_STUB = `export function useState<T>(init: T): [T, (v: T) => void] {
  return [init, () => {}];
}
export function useEffect(fn: () => void | (() => void), deps?: unknown[]): void {
  fn();
}
export function useMemo<T>(fn: () => T, _deps: unknown[]): T {
  return fn();
}
export function useCallback<T>(fn: T, _deps: unknown[]): T {
  return fn;
}
export function useRef<T>(current: T): { current: T } {
  return { current };
}
export function memo<T>(c: T): T {
  return c;
}
export function forwardRef<T>(c: T): T {
  return c;
}
export function useQuery(_q: string): { data?: string[]; isLoading: boolean } {
  return { isLoading: false };
}
export const api = { post: { list: { useQuery } } };
`;

/** A TSX component file: state, refs, memos, an effect, handlers, JSX arrows, a props interface. */
export const COMPONENT = `import { api, forwardRef, memo, useQuery, useCallback, useEffect, useMemo, useRef, useState } from "./react";

export interface Todo {
  id: string;
  title: string;
}

/** Props of the list. */
export interface TodoListProps {
  /** The items to show. */
  items: Todo[];
  title?: string;
  onToggle: (id: string) => void;
  onRemove(
    id: string,
  ): void;
}

export type FilterProps = { filter: string; setFilter: (f: string) => void };

export function TodoList({ items, title, onToggle, onRemove }: TodoListProps) {
  const [query, setQuery] = useState("");
  const {
    current,
  } = useRef<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setQuery(""), 10);
    return () => clearTimeout(t);
  }, []);
  const visible = useMemo(() => items.filter((t) => t.title.includes(query)), [items, query]);
  const handleToggle = useCallback((id: string) => onToggle(id), [onToggle]);
  const handleKeyDown = (e: { key: string }) => {
    if (e.key === "Escape") setQuery("");
  };
  function handleSubmit(e: { preventDefault(): void }) {
    const trimmed = query.trim();
    if (trimmed) e.preventDefault();
  }
  const total = items.length;
  return (
    <form onSubmit={handleSubmit}>
      <h1>{title ?? current}</h1>
      <input value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={handleKeyDown} />
      {visible.map((t) => (
        <li key={t.id} onClick={() => handleToggle(t.id)}>
          {t.title}
          <button onClick={() => onRemove(t.id)}>{total}</button>
        </li>
      ))}
    </form>
  );
}

export const Filter = memo(({ filter, setFilter }: FilterProps) => {
  const pick = (f: string) => setFilter(f);
  return <button onClick={() => pick("all")}>{filter}</button>;
});

export function Summary(props: TodoListProps) {
  return <p>{props.items.length}</p>;
}

export const Field = forwardRef(function Field(props: FilterProps, ref: unknown) {
  const [open, setOpen] = useState(false);
  function toggle() {
    setOpen(!open);
  }
  return <input ref={ref as never} onFocus={toggle} value={props.filter} />;
});

export function Posts() {
  const { data = [], isLoading } = useQuery("posts");
  const {
    data: rows = [],
    isLoading: busy,
  } = api.post.list.useQuery("rows");
  const onPick: (id: string) => void = useCallback((id: string) => id, []);
  let timer
  const ref = useRef(0)
  const index = useMemo(() => {
    const seen = useRef(1);
    return seen.current + ref.current;
  }, [])
  return <p onClick={() => timer}>{isLoading || busy ? data.length : rows.length + index}{String(onPick)}</p>;
}
`;

/**
 * An arrow component with typed, destructured props whose parameter list spans many lines,
 * and a style object with more than 10 keys.
 */
export const ROW = `import { useState } from "./react";

const make = (o: Record<string, Record<string, number>>) => o;

export const Row = ({
${Array.from({ length: 20 }, (_, i) => `  p${i},`).join("\n")}
  onDone,
}: {
${Array.from({ length: 20 }, (_, i) => `  p${i}?: number;`).join("\n")}
  onDone: (() => void) | undefined;
}) => {
  const [open, setOpen] = useState(false);
  const handlePress = () => {
    setOpen(!open);
    onDone?.();
  };
  const sum = p0 ?? 0;
  return <div onClick={() => handlePress()}>{sum}</div>;
};

export const styles = make({
${Array.from({ length: 11 }, (_, i) => `  key${i}: { flex: ${i} },`).join("\n")}
});

export const small = {
${Array.from({ length: 10 }, (_, i) => `  key${i}: ${i},`).join("\n")}
};

export interface Wide {
${Array.from({ length: 20 }, (_, i) => `  f${i}: number;`).join("\n")}
}
`;
