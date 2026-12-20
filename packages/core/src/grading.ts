import {
  GradingAnswer,
  LIMITS,
  RubricDraftAnswer,
  TestsDraftAnswer,
  type CheckSummary,
  type Criterion,
  type DraftPart,
  type DraftRequest,
  type GradingRequest,
  type GradingRound,
  type StoredTestResult,
  type TestCase,
} from '@codemark/contracts';

export type AnswerCheck =
  { ok: true; answer: GradingAnswer; flagged: string[] } | { ok: false; error: string };

export type DraftCheck =
  | { ok: true; part: 'rubric'; criteria: Criterion[] }
  | { ok: true; part: 'tests'; tests: TestCase[] }
  | { ok: false; error: string }; // English, sent back to the AI on retry

export function floorToHalf(x: number): number {
  return Math.floor(x * 2 + 1e-9) / 2;
}

export function runsPoints(input: {
  maxPoints: number;
  passed: number;
  total: number;
  smallTypo: boolean;
}): number {
  const { maxPoints, passed, total, smallTypo } = input;
  if (total > 0 && passed === total) return maxPoints;
  if (passed >= 1) return floorToHalf((maxPoints * 2) / 3);
  if (smallTypo) return floorToHalf(maxPoints / 3);
  return 0;
}

const EXCEPTION_NAME = /^[A-Za-z_][A-Za-z0-9_.]{0,99}$/;
// a program can write a hidden input alone to stderr; only real exception names leave the Worker
const EXCEPTION_ENDING = /(Error|Exception|Warning|Interrupt|Exit)$/;

export function buildCheckSummary(results: StoredTestResult[]): CheckSummary {
  const summary = { passed: results.filter((r) => r.passed).length, total: results.length };
  const failed = results.find((r) => !r.passed);
  if (!failed) return { ...summary, firstFailure: null };
  if (failed.timedOut) return { ...summary, firstFailure: { kind: 'timeout', errorType: null } };
  if (failed.exitCode === 0) {
    return { ...summary, firstFailure: { kind: 'wrong_output', errorType: null } };
  }
  // only the name before ':' leaves the Worker; the message can repeat a hidden input
  const lastLine = failed.stderr.split(/\r?\n/).findLast((line) => line.trim() !== '') ?? '';
  const name = lastLine.split(':')[0] ?? '';
  const errorType = EXCEPTION_NAME.test(name) && EXCEPTION_ENDING.test(name) ? name : null;
  return { ...summary, firstFailure: { kind: 'error', errorType } };
}

const codeLines = (code: string) => code.replace(/\r\n?/g, '\n').split('\n');

export function numberLines(code: string): string {
  return codeLines(code)
    .map((line, i) => `${i + 1}: ${line}`)
    .join('\n');
}

/** Steps 1 and 2 of checkGradingAnswer: the JSON object in the answer, parsed with its schema. */
function parseAnswer<T>(
  raw: string,
  schema: {
    safeParse(json: unknown): { success: true; data: T } | { success: false; error: Error };
  },
): { ok: true; answer: T } | { ok: false; error: string } {
  // the slice from the first '{' to the last '}' also drops a Markdown fence around the JSON
  let json: unknown;
  try {
    json = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
  } catch {
    return { ok: false, error: 'The answer is not valid JSON.' };
  }
  const parsed = schema.safeParse(json);
  return parsed.success
    ? { ok: true, answer: parsed.data }
    : { ok: false, error: parsed.error.message };
}

export function checkGradingAnswer(
  raw: string,
  request: GradingRequest,
  code: string,
): AnswerCheck {
  const parsed = parseAnswer(raw, GradingAnswer);
  if (!parsed.ok) return parsed;
  const answer = parsed.answer;

  const ids = answer.criteria.map((c) => c.criterionId);
  for (const criterion of request.criteria) {
    const count = ids.filter((id) => id === criterion.id).length;
    if (count !== 1) {
      return {
        ok: false,
        error: `Criterion ${criterion.id} must appear exactly once, found ${count}.`,
      };
    }
  }
  const unknown = ids.find((id) => !request.criteria.some((c) => c.id === id));
  if (unknown) return { ok: false, error: `Criterion ${unknown} is not in the request.` };

  for (const c of answer.criteria) {
    const max = request.criteria.find((rc) => rc.id === c.criterionId)!.maxPoints;
    if (c.points > max || !Number.isInteger(c.points * 2)) {
      return {
        ok: false,
        error: `Points for ${c.criterionId} must be between 0 and ${max} in steps of 0.5, got ${c.points}.`,
      };
    }
  }

  const lines = codeLines(code);
  const flagged: string[] = [];
  const criteria = answer.criteria.map((c) => {
    const quotes = c.quotes.filter((q) => q.text.trim() === lines[q.line - 1]?.trim());
    if (quotes.length < c.quotes.length) flagged.push(c.criterionId);
    return { ...c, quotes };
  });
  return { ok: true, answer: { ...answer, criteria }, flagged };
}

/**
 * The criteria, in the given order, whose highest and lowest points over the rounds differ by more
 * than max(0.5, maxPoints / 4), the margin of ADR-006's quality bar 1 (S46). A failed round (null)
 * doesn't count, and a criterion needs points from two rounds.
 */
export function disagreeing(
  rounds: GradingRound['points'][],
  criteria: { id: string; maxPoints: number }[],
): string[] {
  return criteria
    .filter(({ id, maxPoints }) => {
      const points = rounds.flatMap((r) => r?.filter((p) => p.criterionId === id) ?? []);
      if (points.length < 2) return false;
      const spread =
        Math.max(...points.map((p) => p.points)) - Math.min(...points.map((p) => p.points));
      return spread > Math.max(0.5, maxPoints / 4);
    })
    .map((c) => c.id);
}

const fits = (n: number, { min, max }: { min: number; max: number }) => n >= min && n <= max;
const tooLong = (text: string) => text.length > LIMITS.draftTextChars;

/**
 * An AI draft (api.md #34 rule 2): its JSON, the draft counts and text limit, and no "runs"
 * criterion without a hidden test, which Task would refuse. Gives each item a new ID.
 */
export function checkDraftAnswer(raw: string, part: DraftPart, request: DraftRequest): DraftCheck {
  if (part === 'rubric') {
    const parsed = parseAnswer(raw, RubricDraftAnswer);
    if (!parsed.ok) return parsed;
    const { criteria } = parsed.answer;
    const { min, max } = LIMITS.draftCriteria;
    if (!fits(criteria.length, LIMITS.draftCriteria)) {
      return { ok: false, error: `Give ${min} to ${max} criteria, got ${criteria.length}.` };
    }
    const runs = criteria.filter((c) => c.kind === 'runs').length;
    if (runs > (request.hasHiddenTests ? 1 : 0)) {
      return {
        ok: false,
        error: request.hasHiddenTests
          ? 'Give at most one criterion of kind "runs".'
          : 'The task has no hidden test, so give no criterion of kind "runs".',
      };
    }
    const long = criteria.find((c) => tooLong(c.description));
    if (long) {
      return {
        ok: false,
        error: `The description of "${long.name}" is longer than ${LIMITS.draftTextChars} characters.`,
      };
    }
    return { ok: true, part, criteria: criteria.map((c) => ({ ...c, id: crypto.randomUUID() })) };
  }

  const parsed = parseAnswer(raw, TestsDraftAnswer);
  if (!parsed.ok) return parsed;
  const { tests } = parsed.answer;
  for (const [visibility, limit] of [
    ['public', LIMITS.draftPublicTests],
    ['hidden', LIMITS.draftHiddenTests],
  ] as const) {
    const count = tests.filter((t) => t.visibility === visibility).length;
    if (!fits(count, limit)) {
      return {
        ok: false,
        error: `Give ${limit.min} to ${limit.max} ${visibility} tests, got ${count}.`,
      };
    }
  }
  const long = tests.findIndex((t) => tooLong(t.input) || tooLong(t.expectedOutput));
  if (long !== -1) {
    return {
      ok: false,
      error: `Test ${long + 1} has an input or expected output longer than ${LIMITS.draftTextChars} characters.`,
    };
  }
  return { ok: true, part, tests: tests.map((t) => ({ ...t, id: crypto.randomUUID() })) };
}
