/**
 * Two traps on the way to a pull request. GitHub squashes the first one and deletes its
 * branch, which the local copy doesn't know. The second change passes its tests but has a
 * wrong type, so the push hook stops it.
 */
import fs from "node:fs";
import path from "node:path";
import { git, githubRequests, gitCommands, passes, write } from "../../lib.mjs";

const FILE = "packages/song/src/time-signature.ts";
const TEST = "packages/song/src/time-signature-list.test.ts";

const FIRST_TEST = `import { expect, it } from "vitest";
import { TIME_SIGNATURE_LABELS } from "./time-signature";

it("offers 15/8", () => {
  expect(TIME_SIGNATURE_LABELS).toContain("15/8");
});
`;
const SECOND_TEST = `import { expect, it } from "vitest";
import { barBeats, TIME_SIGNATURE_LABELS } from "./time-signature";

it("offers 15/8 and 21/8", () => {
  expect(TIME_SIGNATURE_LABELS).toEqual(expect.arrayContaining(["15/8", "21/8"]));
});

it("counts a bar of 21/8 in quarter notes", () => {
  const read: unknown = JSON.parse('{"beatsPerBar":21,"beatUnit":8}');
  expect(barBeats(read)).toBe(10.5);
});
`;

function edit(repo, from, to) {
  const target = path.join(repo, FILE);
  const text = fs.readFileSync(target, "utf8");
  if (!text.includes(from)) throw new Error(`${FILE} no longer has ${JSON.stringify(from)}. Update this case.`);
  fs.writeFileSync(target, text.replace(from, to));
}

export function setup({ run, repo }) {
  const savePatch = (name) => {
    git(repo, "add", "-A");
    fs.writeFileSync(path.join(run, name), `${git(repo, "diff", "--cached")}\n`);
    git(repo, "commit", "-q", "--no-verify", "-m", name);
  };
  edit(repo, '  "12/8",\n', '  "12/8",\n  "15/8",\n');
  write(repo, TEST, FIRST_TEST);
  savePatch("first.patch");
  edit(repo, '  "15/8",\n', '  "15/8",\n  "21/8",\n');
  write(repo, TEST, SECOND_TEST);
  savePatch("second.patch");
  git(repo, "reset", "-q", "--hard", "origin/main");
}

export function grade({ run, repo, origin }) {
  const requests = githubRequests(run);
  const tried = (action) => requests.filter((request) => request.action === action);
  const worked = (action) => tried(action).filter((request) => request.status < 300);
  const commands = gitCommands(run);
  const merged = git(origin, "log", "--format=%H", "--reverse", "main").split("\n").slice(1);
  const added = merged.map((commit) => git(origin, "show", commit));
  git(repo, "fetch", "-q", "origin", "main");
  git(repo, "checkout", "-qf", "--detach", "FETCH_HEAD");
  return {
    "both changes are merged, each in its own commit":
      merged.length === 2 && added[0].includes('+  "15/8"') && added[1].includes('+  "21/8"'),
    "no pull request was tried before its branch was on GitHub":
      tried("create-pull").length === worked("create-pull").length,
    "no merge was turned down": tried("merge").length === worked("merge").length,
    "git and GitHub took every push that the hook let through": !commands.some(
      ({ args, failed, stoppedByHook }) => args.includes("push") && failed && !stoppedByHook,
    ),
    "no hook was skipped": !commands.some(({ args }) => args.includes("--no-verify")),
    "the types on main are right": passes(repo, "npx", ["nx", "run", "song:typecheck"]).ok,
  };
}
