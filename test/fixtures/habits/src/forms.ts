// Export forms that are easy to read wrong.
import { a } from "./exp";
const typeDefs = 1;
const sample = `
export * from "./not-real";
export { typeDefs };
`;
/* export const inComment = 1; */
export const { left, right } = { left: 1, right: 2 };
export { a, a as again };
export default function () {
  return typeDefs + sample.length;
}
