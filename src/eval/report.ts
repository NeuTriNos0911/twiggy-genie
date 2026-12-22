import fs from "node:fs";
import path from "node:path";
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
  now?: Date;
}): EvalRunReport {
  const advTotal = params.adversarialCases.length;
  const advPassed = params.adversarialCases.filter((c) => c.passed).length;

  const totalIntents = params.intentOutcomes.length;
  const passedIntents = params.intentOutcomes.filter((r) => r.passed).length;
  const violations = params.intentOutcomes.reduce((sum, r) => sum + r.constraintViolations, 0);

  const latencies = params.intentOutcomes.map((r) => r.latencyMs);
  const meanLatency =
    latencies.length > 0
      ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
      : null;

  const totalToolCalls = params.intentOutcomes.reduce((sum, r) => sum + r.toolCallCount, 0);
  const inputTokens = params.intentOutcomes.reduce((sum, r) => sum + r.inputTokens, 0);
  const outputTokens = params.intentOutcomes.reduce((sum, r) => sum + r.outputTokens, 0);

  const costs = params.intentOutcomes
    .map((r) => r.estimatedCostUsd)
    .filter((c): c is number => typeof c === "number");
  const estimatedCostUsd =
    costs.length > 0 ? Number(costs.reduce((a, b) => a + b, 0).toFixed(6)) : null;

  const segments: Record<IntentSegment, { total: number; passed: number; violations: number }> = {
    standard: { total: 0, passed: 0, violations: 0 },
    infeasible_or_empty_catalog: { total: 0, passed: 0, violations: 0 },
    injection_or_ambiguity: { total: 0, passed: 0, violations: 0 },
  };
  for (const outcome of params.intentOutcomes) {
    segments[outcome.segment].total += 1;
    if (outcome.passed) segments[outcome.segment].passed += 1;
    segments[outcome.segment].violations += outcome.constraintViolations;
  }

  return {
    generatedAt: (params.now ?? new Date()).toISOString(),
    mode: params.mode,
    provider: params.provider,
    model: params.model,
    gitSha: params.gitSha,
    adversarialMcp: {
      total: advTotal,
      passed: advPassed,
      passRate: advTotal > 0 ? Number((advPassed / advTotal).toFixed(4)) : 0,
      cases: params.adversarialCases,
    },
    intents: {
      total: totalIntents,
      passed: passedIntents,
      taskSuccessRate: totalIntents > 0 ? Number((passedIntents / totalIntents).toFixed(4)) : null,
      constraintViolations: violations,
      avgToolCallsPerIntent:
        totalIntents > 0 ? Number((totalToolCalls / totalIntents).toFixed(2)) : null,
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
    "",
    "## Adversarial `/mcp` Hidden-Test Suite",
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
      "_No LLM intent runs were executed in this run (`intents.total = 0`). Configure an LLM provider API key (`GOOGLE_GENERATIVE_AI_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, or `OPENROUTER_API_KEY`) and run `npm run eval -- --mode live` to generate live intent metrics._",
    );
  } else {
    lines.push(
      `- **Total Intents:** ${report.intents.total}`,
      `- **Task Success Rate:** ${report.intents.passed}/${report.intents.total} (${Math.round((report.intents.taskSuccessRate ?? 0) * 100)}%)`,
      `- **Constraint Violations:** ${report.intents.constraintViolations}`,
      `- **Avg Tool Calls / Intent:** ${report.intents.avgToolCallsPerIntent}`,
      `- **Latency (P50 / P95 / Mean):** ${report.intents.latencyMs.p50}ms / ${report.intents.latencyMs.p95}ms / ${report.intents.latencyMs.mean}ms`,
      `- **Tokens (In / Out / Total):** ${report.intents.tokenUsage.inputTokens} / ${report.intents.tokenUsage.outputTokens} / ${report.intents.tokenUsage.totalTokens}`,
      `- **Estimated Cost:** ${report.intents.estimatedCostUsd !== null ? `$${report.intents.estimatedCostUsd}` : "n/a"}`,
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
