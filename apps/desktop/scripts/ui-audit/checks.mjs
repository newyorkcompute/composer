import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { navigation, snapshot } from "lighthouse";
import { pageFunctions } from "lighthouse/core/lib/page-functions.js";

import { desktopRoot } from "../composer-app/app.mjs";
import { ACCEPTED_AUDITS, ACCEPTED_ELEMENTS } from "./accepted.mjs";

const axeSource = fs.readFileSync(
  fileURLToPath(import.meta.resolve("axe-core/axe.min.js")),
  "utf8",
);

/** The window is the real one, so Lighthouse must not resize or slow it down. */
const LIGHTHOUSE_FLAGS = {
  formFactor: "desktop",
  screenEmulation: { disabled: true },
  throttlingMethod: "provided",
};

/**
 * Every axe rule, including best practices and the ones axe leaves off by default.
 * `accepted` holds the entries of ACCEPTED_ELEMENTS that covered a finding.
 */
export async function runAxe(page) {
  await page.evaluate(axeSource);
  const { needsReview, violations } = await page.evaluate(async (acceptedElements) => {
    const { axe } = window;
    const rules = Object.fromEntries(
      axe.getRules().map(({ ruleId }) => [ruleId, { enabled: true }]),
    );
    // AAA contrast asks for a different palette. AA is checked.
    rules["color-contrast-enhanced"] = { enabled: false };
    // Rejects the focusable separator and group patterns that ARIA describes.
    rules["focus-order-semantics"] = { enabled: false };
    const results = await axe.run(document, { rules, elementRef: true });
    return {
      needsReview: results.incomplete.reduce((sum, rule) => sum + rule.nodes.length, 0),
      violations: results.violations.flatMap((rule) =>
        rule.nodes.map((node) => ({
          problem: `${rule.id}: ${rule.help} (${node.target.join(" ")})`,
          acceptedIndex: acceptedElements.findIndex(
            (entry) => entry.rule === rule.id && node.element.matches(entry.within),
          ),
        })),
      ),
    };
  }, ACCEPTED_ELEMENTS);
  return {
    needsReview,
    problems: violations.filter((v) => v.acceptedIndex === -1).map((v) => v.problem),
    accepted: new Set(
      violations.filter((v) => v.acceptedIndex !== -1).map((v) => ACCEPTED_ELEMENTS[v.acceptedIndex]),
    ),
  };
}

/** SEO and agentic browsing are left out: they ask for search and llms.txt files. */
const CATEGORIES = ["accessibility", "best-practices"];

function isAcceptedAudit(audit, entry) {
  const items = audit.details?.items ?? [];
  return (
    entry.audit === audit.id &&
    items.length > 0 &&
    items.every((item) => JSON.stringify(item).includes(entry.everyItemMentions))
  );
}

/** Failed audits that count towards a category's score, minus the accepted ones. */
function readLighthouse({ lhr, report }, categories) {
  if (lhr.runtimeError) throw new Error(`Lighthouse: ${lhr.runtimeError.message}`);
  const accepted = new Set();
  const problems = [];
  for (const { id, weight } of categories.flatMap((name) => lhr.categories[name].auditRefs)) {
    const audit = lhr.audits[id];
    if (weight === 0 || audit.score === null || audit.score === 1) continue;
    // runAxe judges the same rule element by element.
    if (ACCEPTED_ELEMENTS.some((entry) => entry.rule === id)) continue;
    const entry = ACCEPTED_AUDITS.find((candidate) => isAcceptedAudit(audit, candidate));
    if (entry) accepted.add(entry);
    else problems.push(`Lighthouse ${id}: ${audit.title}`);
  }
  const scores = Object.fromEntries(
    Object.entries(lhr.categories).map(([name, { score }]) => [name, Math.round(score * 100)]),
  );
  return { accepted, problems, report, scores };
}

/** Scores the window as it stands, so an open menu or dialog is part of the page. */
export async function runLighthouseSnapshot(page) {
  // It keeps the processor busy for a second to rate the computer, which only matters for timings.
  pageFunctions.computeBenchmarkIndex = () => 0;
  const result = await snapshot(page, {
    flags: {
      ...LIGHTHOUSE_FLAGS,
      onlyCategories: CATEGORIES,
      output: "html",
      // It resizes the window and waits a second. Each scene already has a screenshot.
      disableFullPageScreenshot: true,
    },
  });
  return readLighthouse(result, CATEGORIES);
}

const CONTENT_TYPES = {
  ".css": "text/css",
  ".html": "text/html",
  ".js": "text/javascript",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
};

/** Lighthouse only times http pages, so this serves the built renderer from disk. */
async function serveRenderer() {
  const root = path.join(desktopRoot, ".vite/renderer/main_window");
  const server = http.createServer((request, response) => {
    const file = path.join(root, new URL(request.url, "http://localhost").pathname);
    if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, {
      "Content-Type": CONTENT_TYPES[path.extname(file)] ?? "application/octet-stream",
    });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server;
}

/** Times a real load in the app's own window. It leaves the window on that page. */
export async function runLighthouseLoad(page) {
  const server = await serveRenderer();
  try {
    const url = `http://127.0.0.1:${server.address().port}/index.html`;
    const result = await navigation(page, url, {
      flags: {
        ...LIGHTHOUSE_FLAGS,
        onlyCategories: ["performance", ...CATEGORIES],
        output: "html",
      },
    });
    return readLighthouse(result, CATEGORIES);
  } finally {
    server.close();
  }
}
