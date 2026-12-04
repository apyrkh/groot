import { Job } from "./job";

// A run is one call of run on a new job.

export function run(): string {
  return new Job().run();
}
