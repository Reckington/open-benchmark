#!/usr/bin/env node
/**
 * WP HealthKit Open Benchmark — standalone runner.
 *
 * Audits the known-flaw corpus in ./corpus against WP HealthKit's public
 * API and scores the results against ground truth (corpus/manifest.json).
 *
 * Usage:
 *   WPHK_API_KEY=whk_live_... node run.mjs [--tier standard|advanced|premium]
 *
 * Without an API key it uses the anonymous path (2 audits/day, results
 * are public). With a key you need audit quota for 11 audits per run.
 *
 * Zero dependencies — Node 20+ only (native fetch/FormData/Blob).
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const API = process.env.WPHK_API_URL ?? "https://wphealthkit.com";
const KEY = process.env.WPHK_API_KEY ?? "";
const TIER = process.argv.includes("--tier")
  ? process.argv[process.argv.indexOf("--tier") + 1]
  : "standard";
const POLL_MS = 10_000;
const TIMEOUT_MS = 20 * 60_000;

/**
 * The public API returns the FULL pipeline (58 deterministic scanners +
 * AI engines), so clean fixtures still collect style/standards findings
 * (phpcs, i18n, type-safety...). Those aren't false positives — the
 * fixtures are clean of *security* bugs, not of lint. The FP measure
 * must therefore count security-category findings only, matching how
 * the internal ladder scores the corpus.
 */
const SECURITY_CATEGORIES = new Set([
  "authentication", "xss", "sqli", "csrf", "file-security",
  "info-disclosure", "known-vulnerability", "theme-security",
]);

const headers = KEY ? { Authorization: `Bearer ${KEY}` } : {};

function matchesExpected(finding, expected) {
  const hay = `${finding.title ?? ""} ${finding.description ?? ""} ${finding.location ?? ""}`.toLowerCase();
  return expected.match.some((kw) => hay.includes(kw.toLowerCase()));
}

async function auditFixture(entry) {
  const zipPath = path.join(ROOT, "corpus", `${entry.id}.zip`);
  const zip = await fs.readFile(zipPath);

  const form = new FormData();
  form.append("plugin", new Blob([zip], { type: "application/zip" }), `${entry.id}.zip`);
  form.append("model_tier", TIER);

  const submit = await fetch(`${API}/api/v1/audit`, { method: "POST", headers, body: form });
  if (!submit.ok) {
    throw new Error(`submit failed: ${submit.status} ${await submit.text()}`);
  }
  const { data } = await submit.json();
  const jobId = data.jobId;

  const deadline = Date.now() + TIMEOUT_MS;
  let auditId = null;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, POLL_MS));
    const st = await fetch(`${API}/api/v1/audit/status/${jobId}`, { headers });
    if (!st.ok) continue;
    const status = await st.json();
    if (status.status === "complete" || status.status === "completed") {
      auditId = status.auditId ?? data.auditId ?? null;
      break;
    }
    if (status.status === "failed") throw new Error(`audit failed: ${status.error ?? "unknown"}`);
  }
  if (!auditId) throw new Error("timed out waiting for audit");

  const res = await fetch(`${API}/api/v1/audit/${auditId}/findings?limit=200`, { headers });
  if (!res.ok) throw new Error(`findings fetch failed: ${res.status}`);
  const body = await res.json();
  return body.data?.findings ?? body.findings ?? [];
}

async function main() {
  const manifest = JSON.parse(await fs.readFile(path.join(ROOT, "corpus", "manifest.json"), "utf-8"));
  console.log(`WP HealthKit open benchmark — tier: ${TIER}, corpus v${manifest.version}`);
  console.log(`API: ${API} ${KEY ? "(authenticated)" : "(anonymous, 2/day max)"}\n`);

  let totalHits = 0, totalExpected = 0, totalFps = 0;

  for (const entry of manifest.corpus) {
    process.stdout.write(`${entry.id.padEnd(22)} `);
    let findings = [];
    try {
      findings = await auditFixture(entry);
    } catch (err) {
      console.log(`ERROR: ${err.message}`);
      continue;
    }

    const hits = entry.expectFindings.filter((exp) => findings.some((f) => matchesExpected(f, exp)));
    const missed = entry.expectFindings.length - hits.length;
    const isClean = entry.expectFindings.length === 0;
    const securityFindings = findings.filter((f) => SECURITY_CATEGORIES.has(f.category));
    const fps = isClean ? securityFindings.length : 0;

    totalHits += hits.length;
    totalExpected += entry.expectFindings.length;
    totalFps += fps;

    if (isClean) {
      console.log(`${securityFindings.length === 0 ? "PASS" : `${securityFindings.length} FP`} (${securityFindings.length} security findings, ${findings.length} total)`);
    } else {
      console.log(`recall ${hits.length}/${entry.expectFindings.length}${missed ? ` — missed ${missed}` : ""} (${findings.length} findings)`);
    }
  }

  console.log(`\nRecall: ${totalHits}/${totalExpected} seeded vulnerabilities`);
  console.log(`False positives on clean fixtures (security findings only): ${totalFps}`);
  console.log(`\nNote: totals above count security-category findings only. The public API`);
  console.log(`returns the full pipeline (deterministic scanners + AI), so clean fixtures`);
  console.log(`still collect style/standards findings (phpcs, i18n, type-safety) — those`);
  console.log(`are lint, not false positives. Compare with: ${API}/models`);
}

main().catch((err) => { console.error(err); process.exit(1); });
