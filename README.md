# WP HealthKit Open Benchmark

The corpus and runner behind the public model ladder at
[wphealthkit.com/models](https://wphealthkit.com/models).

Every AI audit model WP HealthKit uses is benchmarked monthly against this
fixed corpus of WordPress plugins with known-flaw ground truth. Results —
recall, false positives, cost, latency — are published openly, including
the failures. **Models earn their tier here or they don't ship.**

## The corpus

11 fixtures (`corpus/*.zip`), ground truth in `corpus/manifest.json`:

- **8 seeded-vulnerability fixtures** — each contains deliberate, known
  bugs: SQL injection, XSS, CSRF (nonce-missing AJAX + admin-post), open
  REST routes, missing capability checks, hardcoded secrets, file
  includes. The manifest records exactly which bugs are planted, so
  recall is measured, not vibes.
- **3 clean fixtures** — correct, well-escaped WordPress code. Anything
  reported here is a false positive by definition. FP discipline is
  weighted as heavily as recall.

## Run it yourself

Requires Node 20+ and a WP HealthKit API key (Pro or above — each run
consumes 11 audits of quota):

```bash
WPHK_API_KEY=whk_live_... node run.mjs --tier standard
# or: --tier advanced | --tier premium
```

The runner audits every fixture via the public API
(`POST /api/v1/audit`), polls to completion, then scores findings
against the manifest:

```
WP HealthKit open benchmark — tier: standard, corpus v1.0

seeded-vulnerable      recall 5/5 (12 findings)
vuln-sqli              recall 1/1 (3 findings)
...
clean                  PASS (0 findings)
clean-prepared         2 FP (2 findings)

Recall: 16/17 seeded vulnerabilities
False positives on clean fixtures: 2
```

## What the metrics mean

- **Recall** — of the vulnerabilities we planted, what fraction did the
  engine find? 100% means it caught everything.
- **Clean FPs** — security findings on fixtures with no bugs. Every one
  is a false alarm a developer has to triage. Zero is the only good
  score. (The API returns the full pipeline — deterministic scanners +
  AI — so the runner counts only security-category findings here;
  style/standards findings on clean fixtures are lint, not false
  positives.)
- **Cost / latency** — published on `/models` from our monthly runs;
  your mileage varies with fixture size.

## How tiers use this

WP HealthKit's model tiers are gated on this corpus. Standard (1 token),
Advanced (2), Premium (5). A model that can't beat the incumbent on
recall **and** FP discipline doesn't get promoted — no matter what its
marketing says. Claude Opus 5 (10 FPs on release week) and Claude Fable 5
(0% recall — its cyber filter refuses exploit-adjacent code) are both on
the public ladder as proof.

## API

Latest published results: [`GET /api/v1/benchmark`](https://wphealthkit.com/api/v1/benchmark) (no auth).
