import { greet } from "./lib/greet";

// The job does not run before start; see run below.
export class Job {
  run(): string {
    return greet("job");
  }
}
