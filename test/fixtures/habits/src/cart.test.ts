// Test calls of several runners: groot outline lists them with their ranges.

describe("cart", () => {
  beforeEach(() => {
    reset();
  });
  it("adds an item", () => {
    expect(1).toBe(1);
  });
  it.skip("skipped one", () => {
    expect(2).toBe(2);
  });
  test.only("only one", () => {
    expect(3).toBe(3);
  });
  describe("nested", function () {
    it("works in a function expression", () => {
      expect(4).toBe(4);
    });
  });
  const name = "dynamic";
  it(name + " computed", () => {
    expect(5).toBe(5);
  });
  it("keeps a very long test title keeps a very long test title keeps a very long test title keeps a very long test title keeps a very long test title keeps a very lo", () => {
    expect(6).toBe(6);
  });
  test.each([[1, 2]])("adds %i", (a, b) => {
    expect(a).toBe(b - 1);
  });
  it.todo("later");
  it("uses a map", () => {
    [1, 2].map((x) => x * 2);
  });
});

test.describe("playwright style", () => {
  test("pw test", async () => {
    await test.step("open the page", async () => {
      expect(7).toBe(7);
    });
  });
});

afterAll(() => {
  reset();
});

function reset(): void {}

export function sharedSuite(title: string): void {
  describe(title, () => {
    it("works for every store", () => {
      expect(8).toBe(8);
    });
  });
}
