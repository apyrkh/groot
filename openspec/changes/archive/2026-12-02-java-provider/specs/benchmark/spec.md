## ADDED Requirements

### Requirement: Java tasks
The benchmark SHALL include Java tasks on `mockito/mockito` at commit `32938e6e79f1a650fff2ffe099a10b2c5cd7aee8` (tag `v5.25.0`, Gradle, the S7b repo), cloned into `spikes/.cache/mockito`:
- references of the interface `MockMaker`, with the completeness oracle over every `.java` file of the repo;
- references of the class `Mockito`, with the oracle limited to `mockito-integration-tests/junit-jupiter-parallel-tests` (where S7b found 2 real misses; the whole repo has about 650 files that name `Mockito` only in imports, Javadoc or strings).

Before the tasks, the benchmark SHALL repeat an untimed call until the server is no longer importing; those calls SHALL NOT count in any flow. The tasks SHALL be skipped with a message when the clone or jdtls is missing, and fail when the clone is at another commit. Their tokens SHALL be summed in a new summary key only. The 3 real misses of S7b (`mockito-integration-tests/extensions-tests/src/test/java/org/mockitousage/plugins/donotmockenforcer/DoNotmockEnforcerTest.java` for `MockMaker`, `NestedParallelTest.java` and `ParallelBugTest.java` in `junit-jupiter-parallel-tests/src/test/java/org/mockito/` for `Mockito`) SHALL each end as `found`, `named`, or a `known-miss` whose reason names a checked cause.

#### Scenario: Known S7b misses
- **WHEN** the benchmark runs on the pinned mockito clone with jdtls
- **THEN** none of the 3 files is `unexplained`, and the run exits 0

#### Scenario: No jdtls
- **WHEN** jdtls is not installed
- **THEN** the Java tasks are skipped with a message and the other tasks run as before
