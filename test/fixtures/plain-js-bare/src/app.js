import { joinPath } from "./path.js";

export function home(user) {
  return joinPath("/home", user);
}
