#!/usr/bin/env node
// Deterministic pure-Node benchmark CLI for the fixed-step physics kernel and
// nearest-segment queries. No Three/DOM/browser imports.
//
//   node scripts/bench.mjs                    print timings
//   node scripts/bench.mjs --json             print only machine-readable JSON
//   node scripts/bench.mjs --write-baseline   refresh benchmarks/baseline.json
//   node scripts/bench.mjs --check            compare against the baseline

import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { createCarState, stepCar, SURFACES } from "../src/car-physics.js";
import { createSegmentLocator, fullNearest } from "../src/track-query.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_BASELINE = path.join(ROOT, "benchmarks", "baseline.json");
const BASELINE_VERSION = 1;

const FIXED_STEP = 1 / 120;
const PHYSICS_STEPS_PER_BATCH = 4800;
const NEAREST_QUERIES_PER_BATCH = 1024;
const WARMUP_BATCHES = 2;
const MEASURED_BATCHES = 9;
const FIXTURE_SEGMENTS = 256;
const LOCAL_WINDOW = 32;
const DEFAULT_FACTOR = 5;

// Generous per-metric absolute floors (ms per op) so sub-millisecond timings
// do not flap across machines/Node versions. --check only fails when current
// exceeds max(baseline * factor, floor).
const METRIC_FLOORS = {
  physicsStepMs: 0.05,
  nearestFullMs: 0.25,
  nearestLocalMs: 0.25,
  nearestFallbackMs: 0.25,
};
const METRIC_ORDER = [
  "physicsStepMs",
  "nearestFullMs",
  "nearestLocalMs",
  "nearestFallbackMs",
];

const HANDLING = { power: 1, grip: 1, brakes: 1, steering: 1 };

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

// ----------------------------------------------------------- physics fixture
// 720-step (6 s) repeating drive pattern: launch, corner, brake, settle.
const PHYSICS_INPUTS = Array.from({ length: 720 }, (_, step) => {
  const phase = step % 720;
  if (phase < 300) {
    return {
      throttle: 1,
      brake: 0,
      handbrake: false,
      steer: Math.sin(step * 0.011) * 0.6,
    };
  }
  if (phase < 420) {
    return {
      throttle: 0.4,
      brake: 0,
      handbrake: false,
      steer: Math.sin(step * 0.02) * 0.25,
    };
  }
  if (phase < 600) {
    return {
      throttle: 0,
      brake: 0.7,
      handbrake: false,
      steer: Math.sin(step * 0.031) * 0.4,
    };
  }
  return { throttle: 0.5, brake: 0, handbrake: false, steer: 0 };
});

function runPhysicsBatch() {
  const state = createCarState();
  let trace = 0;
  for (let step = 0; step < PHYSICS_STEPS_PER_BATCH; step += 1) {
    stepCar(
      state,
      PHYSICS_INPUTS[step % PHYSICS_INPUTS.length],
      FIXED_STEP,
      SURFACES.road,
      HANDLING
    );
    if ((step & 63) === 0) trace += state.x + state.vx;
  }
  return {
    checksum:
      state.x + state.z * 3 + state.speed * 7 + state.heading * 11 + trace * 1e-6,
    trace,
  };
}

// ----------------------------------------------------------- nearest fixture
function makeFixturePoints(count = FIXTURE_SEGMENTS) {
  const points = [];
  for (let i = 0; i < count; i += 1) {
    const a = (i / count) * Math.PI * 2;
    const radius =
      180 + 46 * Math.sin(3 * a + 0.5) + 18 * Math.sin(5 * a + 1.1) + 7 * Math.cos(9 * a);
    points.push({
      x: Math.cos(a) * radius,
      y: 10 + 7 * Math.sin(2 * a + 0.7) + 3 * Math.cos(6 * a),
      z: Math.sin(a) * radius * 0.78,
    });
  }
  return points;
}

function pointOnSegment(points, index, t, lateral = 0) {
  const count = points.length;
  const a = points[index];
  const b = points[(index + 1) % count];
  const sx = b.x - a.x;
  const sz = b.z - a.z;
  const sl = Math.hypot(sx, sz) || 1;
  const nx = sz / sl;
  const nz = -sx / sl;
  return {
    x: a.x + sx * t + nx * lateral,
    z: a.z + sz * t + nz * lateral,
  };
}

const TRACK_FIXTURE = makeFixturePoints();
const FIXTURE_COUNT = TRACK_FIXTURE.length;

const FULL_QUERIES = Array.from({ length: NEAREST_QUERIES_PER_BATCH }, (_, q) => {
  const index = (q * 73) % FIXTURE_COUNT;
  const t = 0.15 + 0.7 * (((q * 29) % 101) / 100);
  const lateral = (((q * 17) % 11) - 5) * 1.8;
  return pointOnSegment(TRACK_FIXTURE, index, t, lateral);
});

const LOCAL_QUERIES = Array.from({ length: NEAREST_QUERIES_PER_BATCH }, (_, q) => {
  const index = q % FIXTURE_COUNT;
  const lateral = ((q % 5) - 2) * 0.6;
  return { ...pointOnSegment(TRACK_FIXTURE, index, 0.5, lateral), index };
});

const FALLBACK_QUERIES = Array.from({ length: NEAREST_QUERIES_PER_BATCH }, (_, q) => {
  const index = (q * 85 + 17) % FIXTURE_COUNT;
  return { ...pointOnSegment(TRACK_FIXTURE, index, 0.5, 0), strideIndex: index };
});

// Ground-truth expectations computed once from the full scan.
const EXPECTED_FULL_INDICES = FULL_QUERIES.map(
  (query) => fullNearest(TRACK_FIXTURE, query.x, query.z).index
);
const EXPECTED_FULL_SUM = EXPECTED_FULL_INDICES.reduce((sum, value) => sum + value, 0);
const EXPECTED_LOCAL_INDICES = LOCAL_QUERIES.map(
  (query) => fullNearest(TRACK_FIXTURE, query.x, query.z).index
);
const EXPECTED_LOCAL_SUM = EXPECTED_LOCAL_INDICES.reduce((sum, value) => sum + value, 0);
const EXPECTED_FALLBACK_INDICES = FALLBACK_QUERIES.map(
  (query) => fullNearest(TRACK_FIXTURE, query.x, query.z).index
);
const EXPECTED_FALLBACK_SUM = EXPECTED_FALLBACK_INDICES.reduce(
  (sum, value) => sum + value,
  0
);

function runNearestFullBatch() {
  let indexSum = 0;
  let mismatches = 0;
  for (let q = 0; q < FULL_QUERIES.length; q += 1) {
    const query = FULL_QUERIES[q];
    const hit = fullNearest(TRACK_FIXTURE, query.x, query.z);
    indexSum += hit.index;
    if (hit.index !== EXPECTED_FULL_INDICES[q]) mismatches += 1;
  }
  return { indexSum, mismatches };
}

function runNearestLocalBatch() {
  const locator = createSegmentLocator(TRACK_FIXTURE, { window: LOCAL_WINDOW });
  // Seed a warm hint on the first query so every measured call is a local hit.
  locator.nearest(LOCAL_QUERIES[0].x, LOCAL_QUERIES[0].z);
  let indexSum = 0;
  let mismatches = 0;
  for (let q = 0; q < LOCAL_QUERIES.length; q += 1) {
    const query = LOCAL_QUERIES[q];
    const hit = locator.nearest(query.x, query.z);
    indexSum += hit.index;
    if (hit.index !== EXPECTED_LOCAL_INDICES[q]) mismatches += 1;
  }
  const stats = locator.stats();
  return {
    indexSum,
    mismatches,
    localScans: stats.localScans,
    fallbackScans: stats.fallbackScans,
  };
}

function runNearestFallbackBatch() {
  const locator = createSegmentLocator(TRACK_FIXTURE, { window: LOCAL_WINDOW });
  let indexSum = 0;
  let mismatches = 0;
  for (let q = 0; q < FALLBACK_QUERIES.length; q += 1) {
    const query = FALLBACK_QUERIES[q];
    // Each query is a distant jump with no hint, forcing the full-scan path.
    locator.reset();
    const hit = locator.nearest(query.x, query.z);
    indexSum += hit.index;
    if (hit.index !== EXPECTED_FALLBACK_INDICES[q]) mismatches += 1;
  }
  const stats = locator.stats();
  return {
    indexSum,
    mismatches,
    localScans: stats.localScans,
    fallbackScans: stats.fallbackScans,
    coldFallbacks: stats.coldFallbacks,
    boundaryFallbacks: stats.boundaryFallbacks,
  };
}

// ------------------------------------------------------------- measurements
function measureBatch(runBatch, opsPerBatch, { warmup, batches }) {
  for (let i = 0; i < warmup; i += 1) runBatch();
  const perOpSamples = [];
  const outputs = [];
  for (let i = 0; i < batches; i += 1) {
    const start = performance.now();
    const output = runBatch();
    const elapsed = performance.now() - start;
    perOpSamples.push(elapsed / opsPerBatch);
    outputs.push(output);
  }
  return { msPerOp: median(perOpSamples), outputs };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function runBenchmarks() {
  const physics = measureBatch(runPhysicsBatch, PHYSICS_STEPS_PER_BATCH, {
    warmup: WARMUP_BATCHES,
    batches: MEASURED_BATCHES,
  });
  const referenceChecksum = physics.outputs[0].checksum;
  physics.outputs.forEach((output, index) => {
    const delta = Math.abs(output.checksum - referenceChecksum);
    assert(
      Number.isFinite(output.checksum) &&
        delta <= 1e-6 * Math.max(1, Math.abs(referenceChecksum)),
      `physics batch ${index} diverged from deterministic checksum (delta ${delta})`
    );
  });

  const nearestFull = measureBatch(runNearestFullBatch, NEAREST_QUERIES_PER_BATCH, {
    warmup: WARMUP_BATCHES,
    batches: MEASURED_BATCHES,
  });
  nearestFull.outputs.forEach((output, index) => {
    assert(
      output.mismatches === 0 && output.indexSum === EXPECTED_FULL_SUM,
      `nearest full batch ${index} index sum ${output.indexSum} did not match expected ${EXPECTED_FULL_SUM}`
    );
  });

  const nearestLocal = measureBatch(runNearestLocalBatch, NEAREST_QUERIES_PER_BATCH, {
    warmup: WARMUP_BATCHES,
    batches: MEASURED_BATCHES,
  });
  nearestLocal.outputs.forEach((output, index) => {
    assert(
      output.mismatches === 0 &&
        output.indexSum === EXPECTED_LOCAL_SUM &&
        output.localScans === NEAREST_QUERIES_PER_BATCH &&
        output.fallbackScans === 1,
      `nearest local batch ${index} diverged: sum=${output.indexSum}/${EXPECTED_LOCAL_SUM} mismatches=${output.mismatches} local=${output.localScans} fallback=${output.fallbackScans}`
    );
  });

  const nearestFallback = measureBatch(runNearestFallbackBatch, NEAREST_QUERIES_PER_BATCH, {
    warmup: WARMUP_BATCHES,
    batches: MEASURED_BATCHES,
  });
  nearestFallback.outputs.forEach((output, index) => {
    assert(
      output.mismatches === 0 &&
        output.indexSum === EXPECTED_FALLBACK_SUM &&
        output.localScans === 0 &&
        output.fallbackScans === NEAREST_QUERIES_PER_BATCH &&
        output.coldFallbacks === NEAREST_QUERIES_PER_BATCH,
      `nearest fallback batch ${index} diverged: sum=${output.indexSum}/${EXPECTED_FALLBACK_SUM} mismatches=${output.mismatches} local=${output.localScans} fallback=${output.fallbackScans}`
    );
  });

  const metrics = {
    physicsStepMs: physics.msPerOp,
    nearestFullMs: nearestFull.msPerOp,
    nearestLocalMs: nearestLocal.msPerOp,
    nearestFallbackMs: nearestFallback.msPerOp,
  };
  const nearestLocalSpeedup =
    metrics.nearestLocalMs > 0 ? metrics.nearestFullMs / metrics.nearestLocalMs : 0;

  return {
    metrics,
    nearestLocalSpeedup,
    counts: {
      physicsStepsPerBatch: PHYSICS_STEPS_PER_BATCH,
      nearestQueriesPerBatch: NEAREST_QUERIES_PER_BATCH,
      warmupBatches: WARMUP_BATCHES,
      measuredBatches: MEASURED_BATCHES,
      trackSegments: FIXTURE_COUNT,
      localWindow: LOCAL_WINDOW,
    },
  };
}

// ----------------------------------------------------------------- metadata
function gitCommit() {
  try {
    const commit = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return commit || "unknown";
  } catch {
    return "unknown";
  }
}

function buildMetadata() {
  let cpuModel = "unknown";
  try {
    cpuModel = os.cpus()?.[0]?.model ?? "unknown";
  } catch {
    cpuModel = "unknown";
  }
  return {
    date: new Date().toISOString(),
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    osRelease: os.release(),
    cpuModel,
    gitCommit: gitCommit(),
  };
}

function roundMetric(value) {
  return Number(value.toFixed(6));
}

function buildBaseline(result) {
  const metrics = {};
  for (const name of METRIC_ORDER) {
    metrics[name] = roundMetric(result.metrics[name]);
  }
  return {
    version: BASELINE_VERSION,
    metadata: buildMetadata(),
    metrics,
  };
}

function readBaseline(file) {
  if (!existsSync(file)) {
    throw new Error(
      `baseline not found at ${file}; run with --write-baseline to create it`
    );
  }
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`baseline at ${file} is not valid JSON (${error.message})`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`baseline at ${file} must be a JSON object`);
  }
  if (
    parsed.version !== BASELINE_VERSION ||
    !parsed.metrics ||
    typeof parsed.metrics !== "object" ||
    Array.isArray(parsed.metrics)
  ) {
    throw new Error(
      `baseline at ${file} is malformed (expected version ${BASELINE_VERSION} with a metrics object)`
    );
  }
  for (const name of METRIC_ORDER) {
    const value = parsed.metrics[name];
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
      throw new Error(
        `baseline at ${file} is missing a valid positive numeric metric "${name}"`
      );
    }
  }
  return parsed;
}

function evaluateCheck(result, baseline, factor) {
  const comparisons = {};
  const failures = [];
  for (const name of METRIC_ORDER) {
    const current = result.metrics[name];
    const reference = baseline.metrics[name];
    const floor = METRIC_FLOORS[name] ?? 0;
    const ceiling = Math.max(reference * factor, floor);
    const passed = Number.isFinite(current) && current <= ceiling;
    comparisons[name] = {
      currentMs: roundMetric(current),
      baselineMs: roundMetric(reference),
      ceilingMs: roundMetric(ceiling),
      floorMs: floor,
      factor,
      passed,
    };
    if (!passed) {
      failures.push({
        metric: name,
        currentMs: roundMetric(current),
        baselineMs: roundMetric(reference),
        ceilingMs: roundMetric(ceiling),
      });
    }
  }
  return { ok: failures.length === 0, factor, comparisons, failures };
}

// ---------------------------------------------------------------------- CLI
function parseArgs(argv) {
  const options = {
    json: false,
    writeBaseline: false,
    check: false,
    factor: DEFAULT_FACTOR,
    baseline: DEFAULT_BASELINE,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--json") {
      options.json = true;
    } else if (arg === "--write-baseline") {
      options.writeBaseline = true;
    } else if (arg === "--check") {
      options.check = true;
    } else if (arg === "--factor" || arg.startsWith("--factor=")) {
      const raw = arg === "--factor" ? argv[++i] : arg.slice("--factor=".length);
      const factor = Number(raw);
      if (raw === undefined || raw === "" || !Number.isFinite(factor) || factor <= 0) {
        throw new Error(`invalid --factor value "${raw ?? ""}" (expected a positive number)`);
      }
      options.factor = factor;
    } else if (arg === "--baseline" || arg.startsWith("--baseline=")) {
      const raw = arg === "--baseline" ? argv[++i] : arg.slice("--baseline=".length);
      if (!raw) throw new Error("--baseline requires a file path");
      options.baseline = path.resolve(process.cwd(), raw);
    } else {
      throw new Error(`unknown argument "${arg}"`);
    }
  }
  return options;
}

function formatMs(value) {
  return value.toFixed(6);
}

function printHuman(result, options, extra) {
  const { metrics, counts, nearestLocalSpeedup } = result;
  console.log(
    `Tarmac benchmark: ${counts.trackSegments}-segment fixture, ${counts.warmupBatches} warmup + ${counts.measuredBatches} measured batches`
  );
  console.log(
    `  physicsStepMs        ${formatMs(metrics.physicsStepMs)} ms/step  (${counts.physicsStepsPerBatch} steps/batch)`
  );
  console.log(
    `  nearestFullMs        ${formatMs(metrics.nearestFullMs)} ms/query (${counts.nearestQueriesPerBatch} queries/batch)`
  );
  console.log(
    `  nearestLocalMs       ${formatMs(metrics.nearestLocalMs)} ms/query (${counts.nearestQueriesPerBatch} queries/batch, window ${counts.localWindow})`
  );
  console.log(
    `  nearestFallbackMs    ${formatMs(metrics.nearestFallbackMs)} ms/query (${counts.nearestQueriesPerBatch} queries/batch)`
  );
  console.log(`  nearestLocalSpeedup  ${nearestLocalSpeedup.toFixed(2)}x`);

  if (options.writeBaseline) {
    console.log(`Baseline written: ${options.baseline}`);
  }
  if (extra?.check) {
    const { check } = extra;
    console.log(
      `Baseline check (factor ${check.factor}x vs ${options.baseline}): ${check.ok ? "PASS" : "FAIL"}`
    );
    for (const name of METRIC_ORDER) {
      const row = check.comparisons[name];
      console.log(
        `  ${row.passed ? "PASS" : "FAIL"} ${name}: current ${formatMs(row.currentMs)} ms <= ceiling ${formatMs(row.ceilingMs)} ms (baseline ${formatMs(row.baselineMs)} ms, floor ${row.floorMs} ms)`
      );
    }
    for (const failure of check.failures) {
      console.error(
        `[bench] regression ${failure.metric}: ${failure.currentMs} ms > ${failure.ceilingMs} ms ceiling`
      );
    }
  }
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`[bench] ${error.message}`);
    process.exitCode = 1;
    return;
  }

  // Fail fast on a missing/corrupt baseline unless it is about to be written.
  let baseline = null;
  if (options.check && !options.writeBaseline) {
    try {
      baseline = readBaseline(options.baseline);
    } catch (error) {
      console.error(`[bench] ${error.message}`);
      process.exitCode = 1;
      return;
    }
  }

  let result;
  try {
    result = runBenchmarks();
  } catch (error) {
    console.error(`[bench] benchmark validation failed: ${error.message}`);
    process.exitCode = 1;
    return;
  }

  const baselineDoc = buildBaseline(result);
  if (options.writeBaseline) {
    try {
      mkdirSync(path.dirname(options.baseline), { recursive: true });
      writeFileSync(options.baseline, `${JSON.stringify(baselineDoc, null, 2)}\n`);
    } catch (error) {
      console.error(`[bench] could not write baseline: ${error.message}`);
      process.exitCode = 1;
      return;
    }
  }

  let check = null;
  if (options.check) {
    if (!baseline) {
      try {
        baseline = readBaseline(options.baseline);
      } catch (error) {
        console.error(`[bench] ${error.message}`);
        process.exitCode = 1;
        return;
      }
    }
    check = evaluateCheck(result, baseline, options.factor);
  }

  if (options.json) {
    const payload = {
      version: BASELINE_VERSION,
      metadata: baselineDoc.metadata,
      metrics: baselineDoc.metrics,
      nearestLocalSpeedup: roundMetric(result.nearestLocalSpeedup),
      counts: result.counts,
    };
    if (options.writeBaseline) payload.baseline = options.baseline;
    if (check) payload.check = check;
    console.log(JSON.stringify(payload, null, 2));
  } else {
    printHuman(result, options, { check });
  }

  if (check && !check.ok) process.exitCode = 1;
}

main();
