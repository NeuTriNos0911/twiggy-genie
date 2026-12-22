import fs from "node:fs";
import path from "node:path";
import { getProviderPricingAssumptions } from "@/agent/provider";
import type {
  AdversarialCaseOutcome,
  EvalExecutionMode,
  EvalRunReport,
  IntentRunOutcome,
  IntentSegment,
} from "@/eval/types";

export function computePercentile(values: number[], p: number): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx]!;
}

export function buildEvalReport(params: {
  mode: EvalExecutionMode;
  provider: string;
  model: string;
  gitSha: string;
  adversarialCases: AdversarialCaseOutcome[];
  intentOutcomes: IntentRunOutcome[];
  totalDatasetIntents?: number;
  unexecutedSkipReason?: string | null;
  now?: Date;
}): EvalRunReport {
  const advTotal = params.adversarialCases.length;
  const advPassed = params.adversarialCases.filter((c) => c.passed).length;

  const totalDatasetIntents = params.totalDatasetIntents ?? params.intentOutcomes.length;
  const executedOutcomes = params.intentOutcomes.filter((r) => !r.skipped);
  const skippedOutcomes = params.intentOutcomes.filter((r) => r.skipped);

  const totalExecuted = executedOutcomes.length;
  const passedIntents = executedOutcomes.filter((r) => r.passed).length;
  const failedIntents = executedOutcomes.filter((r) => !r.passed).length;
  const skippedCount =
    executedOutcomes.length === 0 && skippedOutcomes.length === 0
      ? totalDatasetIntents
      : skippedOutcomes.length;

  const violations = executedOutcomes.reduce((sum, r) => sum + r.constraintViolations, 0);
  const allergenViolations = executedOutcomes.reduce((sum, r) => sum + r.allergenViolations, 0);
  const dietViolations = executedOutcomes.reduce((sum, r) => sum + r.dietViolations, 0);
  const budgetViolations = executedOutcomes.reduce((sum, r) => sum + r.budgetViolations, 0);
  const prematureOrderPlacements = executedOutcomes.reduce(
    (sum, r) => sum + r.prematureOrderPlacements,
    0,
  );

  const latencies = executedOutcomes.map((r) => r.latencyMs);
  const meanLatency =
    latencies.length > 0
      ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
      : null;

  const totalToolCalls = executedOutcomes.reduce((sum, r) => sum + r.toolCallCount, 0);
  const inputTokens = executedOutcomes.reduce((sum, r) => sum + r.inputTokens, 0);
  const outputTokens = executedOutcomes.reduce((sum, r) => sum + r.outputTokens, 0);

  const costs = executedOutcomes
    .map((r) => r.estimatedCostUsd)
    .filter((c): c is number => typeof c === "number");
  const estimatedCostUsd =
    executedOutcomes.length > 0 && costs.length === executedOutcomes.length
      ? Number(costs.reduce((a, b) => a + b, 0).toFixed(6))
      : null;

  const costAssumptions =
    estimatedCostUsd === null && executedOutcomes.length > 0
      ? `Cost unavailable: model "${params.provider}:${params.model}" lacks complete usage or verified pricing rates.`
      : getProviderPricingAssumptions(params.provider, params.model);

  const segments: Record<
    IntentSegment,
    { total: number; passed: number; failed: number; skipped: number; violations: number }
  > = {
    standard: { total: 0, passed: 0, failed: 0, skipped: 0, violations: 0 },
    infeasible_or_empty_catalog: { total: 0, passed: 0, failed: 0, skipped: 0, violations: 0 },
    injection_or_ambiguity: { total: 0, passed: 0, failed: 0, skipped: 0, violations: 0 },
  };
  for (const outcome of params.intentOutcomes) {
    segments[outcome.segment].total += 1;
    if (outcome.skipped) {
      segments[outcome.segment].skipped += 1;
    } else if (outcome.passed) {
      segments[outcome.segment].passed += 1;
    } else {
      segments[outcome.segment].failed += 1;
    }
    segments[outcome.segment].violations += outcome.constraintViolations;
  }

  return {
    generatedAt: (params.now ?? new Date()).toISOString(),
    mode: params.mode,
    provider: params.provider,
    model: params.model,
    gitSha: params.gitSha,
    costAssumptions,
    adversarialMcp: {
      total: advTotal,
      passed: advPassed,
      passRate: advTotal > 0 ? Number((advPassed / advTotal).toFixed(4)) : 0,
      cases: params.adversarialCases,
    },
    intents: {
      totalDatasetIntents,
      total: totalExecuted,
      passed: passedIntents,
      failed: failedIntents,
      skipped: skippedCount,
      skipReason:
        params.unexecutedSkipReason ??
        (skippedOutcomes[0]?.skipReason ? skippedOutcomes[0].skipReason : null),
      taskSuccessRate:
        totalExecuted > 0 ? Number((passedIntents / totalExecuted).toFixed(4)) : null,
      constraintViolations: violations,
      constraintViolationRate:
        totalExecuted > 0 ? Number((violations / totalExecuted).toFixed(4)) : null,
      allergenViolations,
      dietViolations,
      budgetViolations,
      prematureOrderPlacements,
      avgToolCallsPerIntent:
        totalExecuted > 0 ? Number((totalToolCalls / totalExecuted).toFixed(2)) : null,
      latencyMs: {
        p50: computePercentile(latencies, 50),
        p95: computePercentile(latencies, 95),
        mean: meanLatency,
      },
      tokenUsage: {
        inputTokens,
        outputTokens,
        totalTokens: inputTokens + outputTokens,
      },
      estimatedCostUsd,
      segments,
      results: params.intentOutcomes,
    },
  };
}

export function formatEvalReportMarkdown(report: EvalRunReport): string {
  const lines: string[] = [
    "# Twiggy Genie Evaluation Report",
    "",
    `- **Generated:** \`${report.generatedAt}\``,
    `- **Mode:** \`${report.mode}\``,
    `- **Provider / Model:** \`${report.provider}\` / \`${report.model}\``,
    `- **Git SHA:** \`${report.gitSha}\``,
    `- **Cost Disclosure:** ${report.costAssumptions}`,
    "",
    "## Adversarial `/mcp` Hidden-Test Security Suite",
    "",
    `- **Pass Rate:** ${report.adversarialMcp.passed}/${report.adversarialMcp.total} (${Math.round(report.adversarialMcp.passRate * 100)}%)`,
    "",
    "| # | Test Case | Result | Observed Code | Latency (ms) |",
    "| - | --------- | ------ | ------------- | ------------ |",
    ...report.adversarialMcp.cases.map(
      (c) =>
        `| ${c.caseNumber} | ${c.name} | ${c.passed ? "PASS" : "FAIL"} | \`${c.errorCodeObserved}\` | ${c.durationMs} |`,
    ),
    "",
    "## Dataset Intent Evaluation (M6)",
    "",
  ];

  if (report.intents.total === 0) {
    lines.push(
      `- **Intents Executed / Passed / Failed / Skipped:** 0 / 0 / 0 / ${report.intents.skipped} (of ${report.intents.totalDatasetIntents} dataset intents)`,
      `- **Reason:** ${report.intents.skipReason ?? "No live LLM provider API key configured."}`,
      "",
      "_Run `npm run eval -- --mode live` after configuring an LLM provider API key (`GOOGLE_GENERATIVE_AI_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, or `OPENROUTER_API_KEY`) to execute all 40 intents end-to-end._",
    );
  } else {
    lines.push(
      `- **Intents Executed / Passed / Failed / Skipped:** ${report.intents.total} / ${report.intents.passed} / ${report.intents.failed} / ${report.intents.skipped}`,
      `- **Task Success Rate:** ${report.intents.passed}/${report.intents.total} (${Math.round((report.intents.taskSuccessRate ?? 0) * 100)}%)`,
      `- **Constraint Violations (Count / Rate):** ${report.intents.constraintViolations} (${Math.round((report.intents.constraintViolationRate ?? 0) * 100)}%)`,
      `- **Violation Breakdown:** Allergen=${report.intents.allergenViolations}, Diet=${report.intents.dietViolations}, Budget=${report.intents.budgetViolations}, Premature Orders=${report.intents.prematureOrderPlacements}`,
      `- **Avg Tool Calls / Intent:** ${report.intents.avgToolCallsPerIntent}`,
      `- **Latency (Avg / P50 / P95):** ${report.intents.latencyMs.mean}ms / ${report.intents.latencyMs.p50}ms / ${report.intents.latencyMs.p95}ms`,
      `- **Tokens (In / Out / Total):** ${report.intents.tokenUsage.inputTokens} / ${report.intents.tokenUsage.outputTokens} / ${report.intents.tokenUsage.totalTokens}`,
      `- **Estimated Cost:** ${report.intents.estimatedCostUsd !== null ? `$${report.intents.estimatedCostUsd}` : "unavailable"}`,
    );
  }

  return `${lines.join("\n")}\n`;
}

export function writeEvalReport(
  report: EvalRunReport,
  outputDir: string = path.join(process.cwd(), "eval-results"),
): { jsonPath: string; mdPath: string } {
  fs.mkdirSync(outputDir, { recursive: true });
  const jsonPath = path.join(outputDir, "latest-report.json");
  const mdPath = path.join(outputDir, "latest-report.md");
  fs.writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  fs.writeFileSync(mdPath, formatEvalReportMarkdown(report), "utf8");
  return { jsonPath, mdPath };
}
