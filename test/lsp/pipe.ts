import type { LspIo } from "../../src/lsp/client";

/** Two connected in-memory ends. Data written to one end arrives at the other. */
export function createPipe(): { a: LspIo; b: LspIo } {
  let aCb: (c: Uint8Array) => void = () => {};
  let bCb: (c: Uint8Array) => void = () => {};
  return {
    a: {
      write: async (bytes) => {
        const copy = bytes.slice();
        queueMicrotask(() => bCb(copy));
      },
      onData: (cb) => {
        aCb = cb;
      },
    },
    b: {
      write: async (bytes) => {
        const copy = bytes.slice();
        queueMicrotask(() => aCb(copy));
      },
      onData: (cb) => {
        bCb = cb;
      },
    },
  };
}
