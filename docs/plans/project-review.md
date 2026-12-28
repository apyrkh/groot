# Brief: project review (discovery)

The brief for D13 item 3, `project-review`, from the owner (2026-12-28). This file is the spec of that item. Delete it when the review is done.

Review this project and prepare a plan to improve it. Read-only: do not change code, tests or settings. Write only the review documents.

## Goal

Engineering excellence: we can change this project correctly, fast and safely.

- A change stays in one part of the code.
- Every test has a reason and can fail for a real fault.
- Checks are fast, and red means a real problem.
- The product works the same for its users. Tell the owner about any change they could notice; the owner decides.

## Context

**Open questions: the owner has not answered them yet. Ask them before step 1, all at once, and write the answers here. Do not start with a guess.**

1. What does the project do, in 1-2 sentences? *Suggestion:* groot helps coding agents avoid mistakes in TypeScript and JavaScript code: it shows where code is used, and renames and moves it safely.
2. What bothers you most? For example slow tests, or small changes that break other things. *Suggestion:* none. On 2026-12-28 the owner asked why the work takes so long; that is a hint, not an answer.
3. What must not be touched: parts, data, decisions? *Suggestion:* the locked decisions in `docs/project-context.md` §1, the positioning texts, the rule that an incomplete rename is refused, and the published command line. The review may question them, as a question to the owner.

What is known already, so the review starts from it:

- Three reviews of 0.14.0 on 2026-12-27 (architecture, correctness, engineering excellence) gave D12: [history/v0.15.md](../history/v0.15.md). Do not repeat their findings. Ask what they did not ask: does each test have a reason, and what creates the same problems again?
- On 2026-12-28 the fresh reviews of `offline-test-types` (#141) and `fix-dot-folders` (#144) each found renames that could lose places and exit with 0. Most cases were about files that no loaded config owns: who owns them, and which settings they get. That is a candidate for a root cause, not a proven one.
- Tests on 2026-12-28: 1,726 tests in 105 files; 97 to 130 s on a laptop with 12 cores; the CI job took 4 min at noon and 6 min 45 s in the evening. In one CI run the test files took 881 s together, and three of them 300 s: `test/shell/test-types.test.ts`, `honest-answers.test.ts` and `kept-names.test.ts`.
- The time of the agents by step and by command: the baseline in D13.

## How to think

- Find the root cause, not only a list of problems. Ask why each problem appeared and what will create it again.
- Reason first, numbers second. Numbers prove a point. They do not replace judgement.
- Do not defend the current code or tests because they exist.
- Prefer to delete or simplify before you add a tool, a layer or a rule.
- Say what is already good and should stay.

## Step 1: the target

Read only the documents and the high-level structure, not the details of the code or tests. On one page, describe:

- the main parts, what each part owns, and the contracts between them;
- the testing strategy: what to prove with unit tests, contract tests, integration tests and a few real user scenarios;
- how tests stay stable: no real waiting, and mocks only at the contracts.

`docs/coding-standards.md` has rules for modules and tests: say what you would change there and why.

## Step 2: the reality

Now read the code and compare it with the target:

- **Architecture:** broken boundaries, hidden state, files that every change touches, unneeded layers.
- **Tests:** for each group, what real fault does it catch? Is this the lowest level that can prove it? Does another test already prove it? Would a normal, wanted change break it? Verdict: keep, merge, move or delete, with one line of reason.
- **Speed:** measure the full check, and find what takes the time and why.
- **Dead code, copies and leftovers.**
- **Way of working:** rules and scripts that waste time for people or AI agents.

For each finding give: place, evidence, effect, root cause, action. Mark it as measured, read in the code, or a guess.

## Step 3: check yourself

Ask a fresh reviewer to attack your most important and your weakest claims. Test them with small experiments in a temporary copy. Correct what was wrong, and say what you did not check.

## Step 4: the plan

- Start with the 3-5 root causes.
- Then list the work in order. For each item: title, why, what changes, size (S/M/L), risk, and how we know it is done.
- First comes a baseline that proves the product still works the same. A safety net comes before big refactoring. `bench/compare.ts` (D13 item 2) is made for this: say if it is enough.
- Before an old test is replaced, break the code on purpose: the old and the new test must both fail.
- List what you leave out, and why.
- End with the questions only the owner can answer, each with your recommendation.

## Output

- Two short documents: `docs/engineering-strategy.md` (the target) and `docs/project-review.md` (the review with the plan). Remove temporary notes and raw data. The repo is public: no local paths, private project names or emails.
- In the chat: a short summary in simple and direct language.
- Then stop. The plan is discussed with the owner first. Do not start the work, and create no tickets, build-order items or OpenSpec changes before the owner's yes.

Use subagents where they save time or keep your context clean. Put the model name in the subagent title. One heavy job at a time.

## Done when

- Both documents exist, and every test group has a verdict with a reason.
- Every finding is marked as measured, read or a guess, and the claims that the fresh reviewer attacked are corrected or kept with the evidence.
- No file outside the two documents, this brief and the status of D13 changed.
