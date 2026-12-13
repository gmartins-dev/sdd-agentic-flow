# Repository audit at 34308ba

The baseline is SAF 8.4.0 on Linux with Node 24. The existing exhaustive CLI
audit passed all 51 scenarios. The installed Biome and Mermaid versions differed
from the lockfile, so the baseline alone cannot certify a clean install.

## Findings before remediation

| Priority | Area | Observation and consequence | Acceptance check |
| --- | --- | --- | --- |
| High | Local persistence | Writing a file with an existing sibling named `<file>.tmp` consumed the sibling. The shared writer also attempted cleanup after failed creation. Config, workspace, provenance, context, Git and HTML writes use this helper. | Preserve both files on contention and clean up only an owned temporary after failure. |
| High | Git visibility | Personal adoption rendered `!drafts` as a negation. A project such as `apps/[ui]` also emitted a character class for local state. Git can leave private work visible while the generated text passes inspection. | Exercise real Git ignore decisions for literal names, ordinary state, and the Team config exception. |
| Medium | Git reconciliation | Block readers and removers require LF after the opening marker. CRLF conversion can leave obsolete exclusions in place when switching to shared specs or purging. Team local specs also appear in two blocks. | Switch visibility after line ending conversion, preserve unrelated rules and verify one rule per local root. |
| Medium | Compatibility | Comparing patch numbers 9007199254740992 and 9007199254740993 returned equality. Lossy conversion affects range checks and update reporting. | Reject unsafe components in all three positions and retain the largest safe value. |
| Medium | Maintainer dependencies | npm reported 29 affected package entries including 14 high, 11 moderate and four low. The production-only audit reported zero. Development tooling still runs in CI. | Refresh affected tools, reinstall from the lockfile and repeat both audits. |

## Additional findings from tracing callers

- The asset cleanup helper treats a failed Git command as proof that a
  directory is untracked. Its current caller is a test. A damaged index
  should leave the directory intact.
- The acceptance parser closes a code fence on a language-tagged example
  inside the fence. This can turn example criteria into real evidence and
  hide the real criterion after the closing fence.
- Chrome used a 980 CSS pixel layout at a simulated 320 pixel mobile width.
  The HTML report lacked a viewport declaration and communicated criterion
  ownership only through indentation. The initial axe scan reported no
  violations despite these manual findings.

## Release gate

The private-context check reads the package manifest through shell process
substitution. A failed package listing can leave the loop empty and still print
PASS. This is a high priority release risk. The check must reject failed,
unreadable or empty manifests and surface scan errors.

## Remediation and regression coverage

| Surface | Change | How to verify |
| --- | --- | --- |
| Persistence | Acquire the guarded temporary exclusively before cleanup becomes possible. | `test/atomic-write.test.ts` covers contention, replacement and failed rename. After an interrupted write, inspect a leftover temporary before moving it aside and retrying. |
| Git | Escape literal names separately from Team patterns, use literal pathspecs, recognize complete marker lines with either newline convention and require a successful empty listing before cleanup. | `test/adoption.test.ts` runs Git against disposable projects, including a bracketed directory, a leading exclamation mark, CRLF and an unreadable index. |
| Versions | Reject components outside the safe integer range. | `test/version-compat.test.ts` checks adjacent large numbers and boundary values. |
| Evidence | Require a bare closing fence. Include parent IDs in row headers and let long paths wrap. | `test/evidence-graph-ac.test.ts` and `test/evidence-graph-html.test.ts` cover parsing, escaping and structure. Chrome measured 320 CSS pixels for both viewport and document after the change. The accessibility tree exposed both IDs and axe reported zero violations on this sample. |
| Dependencies | Refresh the lockfile and Markdown linter. Scope overrides to the selector and math parser dependency trees. | `npm ci`, both npm audits, Markdown lint, link extraction and rendering all passed. Both audits returned zero findings. Revisit the overrides when upstream ranges include patched versions. |
| Release | Check the listing pipeline before scanning. Pass filenames as separate arguments and distinguish grep failures from no matches. | `test/sanitize.test.ts` simulates a failed listing with valid output, malformed JSON, an empty package and a missing file. Run `npm run sanitize` against the actual package. |

## Repository coverage

The CLI review followed setup and adoption through persistence, Git visibility,
doctor output and cleanup. The baseline exercised installation, updates and
removal in isolated projects. The source review also covered the opt-in update
path, the evidence parser and the HTML renderer. The report remains static
with its content security policy and escaped artifact values.

For the 12 published skills, the contract and discovery checks passed. The
task verifier separates evidence collection from edits, and the PR workflow
separates preparation from publication. No skill or shared contract changed.
The CI review checked pinned action references, the Node version matrix and
the private-context check used by the release checklist.

## Verification after fixes

On Linux with Node 24, `npm run check` passed all 444 tests without skips.
Coverage reached 79.77% of lines, 76.95% of branches and 84.49% of functions.
`npm run sanitize` passed on the publishable files. The rerun of
`npm run cli:exhaustive` passed 51 of 51 scenarios with no skips, matching
the baseline. The new focused regressions cover gaps in that baseline.

## Review boundaries

The review combines manual inspection of selected data flows with repository-wide
automated checks. Dependency counts include transitive paths and do not measure
exploitability. The production-only npm result excludes build inputs bundled
into the CLI. Tests in disposable projects cannot establish behavior on every
filesystem, interactive host or remote registry.
