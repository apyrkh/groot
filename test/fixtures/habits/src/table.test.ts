// Table and conditional tests: the servers give their callbacks no name, or no symbol.

describe("price", () => {
  test("plain", () => {});
  test.each([
    { a: 1, b: 2 },
    { a: 2, b: 4 },
    { a: 3, b: 6 },
  ])(
    "doubles $a",
    ({ a, b }) => {
      expect(a * 2).toBe(b);
    },
  );
  test.each`
    a    | b
    ${1} | ${2}
  `("adds $a, $b", ({ a, b }) => {
    const sum = a + b;
    expect(sum).toBe(3);
  });
  test.skipIf(process.env.CI)("needs a screen", () => {
    expect(11).toBe(11);
  });
  it.only.each<number>([1, 2])(name + " %d", (n) => {
    expect(n).toBeGreaterThan(0);
  });
  test.skipIf(slow).each([1])("both %d", (n) => {});
  test.each([1])("named callback", check);
});

describe.each([1, 2])("size %d", (size) => {
  test("fits", () => {
    expect(size).toBeLessThan(3);
  });
  test.each(["x", "y"])("inner %s", (v) => {
    expect(v).toBe(v);
  });
});

const source = `
test.each([1])("in a string", () => {});
`;
// test.each([1])("in a comment", () => {});
const rows = test.each([1, 2]);

it("a title that is long enough to end past the cut of the servers, which is at about 150 characters, so that the end of it can only come from the source: here", () => {
  expect(source).toBe(rows);
});
it("long title long title long title long title long title long title long title long title long title long title long title long title long title long title long title long title long title long title long title long title long title long title long title long title long title long title long title long title long title long title long title ", () => {});
