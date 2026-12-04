import { joinPath } from "../path.js";

export function Link({ dir, name }) {
  return <a href={joinPath(dir, name)}>{name}</a>;
}
