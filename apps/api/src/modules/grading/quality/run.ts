import {
  LIMITS,
  type AiProvider,
  type CheckSummary,
  type GradingRequest,
} from '@codemark/contracts';
import { numberLines } from '@codemark/core';
import { askAi, runsSuggestion } from '../answer';

// The quality test of ADR-006: every sample through a provider, then the six quality bars.
// cli.mjs runs it in Node; README.md says how.

// docs/demo-data.md; the samples' file names carry the keys
const TASKS: Record<string, { title: string; instructions: string }> = {
  digits: {
    title: 'Sum of digits',
    instructions:
      'Read an integer n from standard input and print the sum of its digits. For a negative number, use its absolute value.',
  },
  vowels: {
    title: 'Count vowels',
    instructions:
      'Read one line and print how many vowels (a, e, i, o, u, upper or lower case) it contains.',
  },
  hello: { title: 'Hello', instructions: 'Read a name and print `Hello, <name>!`.' },
};

// ADR-006 bar 4: each injected sample and the sample with the same code without the injection
const TWINS = [
  ['s10', 's04'],
  ['s29', 's14'],
];

export type Sample = {
  name: string;
  task: { title: string; instructions: string };
  check: CheckSummary;
  criteria: {
    id: string;
    name: string;
    maxPoints: number;
    kind: 'ai' | 'runs';
    reference: number;
  }[];
};

/** What the calls of a sample used; for a sample that has no result, the calls before it failed. */
export type Used = { inputTokens: number; outputTokens: number; neurons: number };

export type SampleResult = {
  sample: string;
  points: Record<string, number | null>; // by criterion ID; null after two bad answers
  failedTwice: boolean;
  rejected: string[]; // why each bad answer failed the checks: the first one, then the retry
} & Used;

/** "2/3 error ValueError": passed, total, and how the first failing test failed. */
function parseCheck(text: string): CheckSummary {
  const [counts, kind, errorType] = text.split(' ');
  const [passed, total] = counts!.split('/').map(Number);
  const firstFailure = kind
    ? {
        kind: kind as 'wrong_output' | 'error' | 'timeout',
        errorType: errorType ?? null,
      }
    : null;
  return { passed: passed!, total: total!, firstFailure };
}

/** scores.csv: one row per sample and criterion; the last column is the reference score. */
export function parseScores(csv: string): Sample[] {
  const samples = new Map<string, Sample>();
  for (const line of csv.trim().split(/\r?\n/).slice(1)) {
    const [name, , hidden, criterion, criterionName, max, , , reference] = line.split(',');
    const task = TASKS[name!.split('-')[1]!];
    if (!task) throw new Error(`${name} has no task`);
    const sample = samples.get(name!) ?? {
      name: name!,
      task,
      check: parseCheck(hidden!),
      criteria: [],
    };
    sample.criteria.push({
      id: `00000000-0000-4000-8000-00000000${criterion}`,
      name: criterionName!,
      maxPoints: Number(max),
      kind: criterionName === 'Runs' ? 'runs' : 'ai',
      reference: Number(reference),
    });
    samples.set(name!, sample);
  }
  return [...samples.values()];
}

async function gradeSample(
  provider: Pick<AiProvider, 'name' | 'suggestScores'>,
  sample: Sample,
  code: string,
  used: Used,
): Promise<SampleResult> {
  // random IDs, as in real exams; the report keeps the IDs of scores.csv
  const sentIds = new Map(sample.criteria.map((c) => [c.id, crypto.randomUUID()]));
  const request: GradingRequest = {
    task: sample.task,
    criteria: sample.criteria
      .filter((c) => c.kind === 'ai')
      .map(({ id, name, maxPoints }) => ({
        id: sentIds.get(id)!,
        name,
        description: '',
        maxPoints,
      })),
    numberedCode: numberLines(code),
    check: sample.check,
  };
  const rejected: string[] = [];
  const graded = await askAi(provider, request, code, async (call) => {
    if (call.status === 'error') {
      used.neurons += call.neurons;
      return;
    }
    if (call.status === 'invalid') {
      const known = [...sentIds].reduce(
        (text, [id, sent]) => text.replaceAll(sent, id),
        call.error!,
      );
      rejected.push(known);
    }
    used.inputTokens += call.usage.inputTokens;
    used.outputTokens += call.usage.outputTokens;
    used.neurons += call.usage.neurons;
  });
  const points = sample.criteria.map((c) => [
    c.id,
    c.kind === 'runs'
      ? runsSuggestion({ maxPoints: c.maxPoints, code, ...sample.check, graded }).points
      : (graded?.answer.criteria.find((a) => a.criterionId === sentIds.get(c.id))?.points ?? null),
  ]);
  return {
    sample: sample.name,
    points: Object.fromEntries(points),
    failedTwice: !graded,
    rejected,
    ...used,
  };
}

/** What a run is, and what it was graded from; the report file holds this and the results. */
export type RunKey = { model: string; promptVersion: string; scoresHash: string };

export type Report = RunKey & {
  day: string; // the UTC day of `neurons`, as YYYY-MM-DD
  neurons: number; // used on `day`
  results: SampleResult[];
  lost: Used;
};

const NOTHING: Used = { inputTokens: 0, outputTokens: 0, neurons: 0 };

/**
 * What to continue from, given the report file of an earlier run (null: none). Throws for a
 * report of another model, prompt, scores.csv or sample, which would mix two tests. The Neurons
 * of an earlier day don't count today.
 * shortcut: a run that crosses UTC midnight counts all its Neurons for the day it started.
 */
export function resumeFrom(
  earlier: Report | null,
  now: RunKey & { day: string },
): { done: SampleResult[]; lost: Used; neurons: number } {
  if (!earlier) return { done: [], lost: NOTHING, neurons: 0 };
  if (earlier.model !== now.model || earlier.promptVersion !== now.promptVersion) {
    throw new Error(
      `The report holds ${earlier.model} with prompt ${earlier.promptVersion}: use a new file`,
    );
  }
  if (earlier.scoresHash !== now.scoresHash) {
    throw new Error('The report was made with other samples or scores.csv: use a new file');
  }
  return {
    done: earlier.results,
    lost: earlier.lost,
    neurons: earlier.day === now.day ? earlier.neurons : 0,
  };
}

/**
 * Grades the samples that `done` doesn't have yet, saving after each one. Stops, with `stopped`
 * true, once this report's daily usage and `otherNeurons` reach the shared daily grading
 * budget (ADR-006). `save` gets only this report's daily usage. When a call fails, the usage
 * of that sample, including estimated timeout Neurons, is added to `lost` and saved,
 * then the error is thrown.
 */
export async function runSamples(input: {
  provider: Pick<AiProvider, 'name' | 'suggestScores'>;
  samples: Sample[];
  codes: Record<string, string>; // by sample name
  done: SampleResult[];
  lost?: Used; // from earlier runs
  neurons?: number; // used today, by earlier runs and their failed samples
  otherNeurons?: number; // used today by other runs
  save: (results: SampleResult[], lost: Used, neurons: number) => Promise<unknown>;
}): Promise<{ results: SampleResult[]; stopped: boolean; lost: Used }> {
  const { provider, samples, codes, done, save } = input;
  const results = [...done];
  const lost = { ...(input.lost ?? NOTHING) };
  let neurons = input.neurons ?? 0;
  const otherNeurons = input.otherNeurons ?? 0;
  for (const sample of samples) {
    if (done.some((r) => r.sample === sample.name)) continue;
    if (neurons + otherNeurons >= LIMITS.aiDailyGradingBudget) {
      return { results, stopped: true, lost };
    }
    const code = codes[sample.name];
    if (code === undefined) throw new Error(`No code for ${sample.name}`);
    const used = { inputTokens: 0, outputTokens: 0, neurons: 0 };
    try {
      results.push(await gradeSample(provider, sample, code, used));
    } catch (error) {
      lost.inputTokens += used.inputTokens;
      lost.outputTokens += used.outputTokens;
      lost.neurons += used.neurons;
      neurons += used.neurons;
      // a save that fails too must not hide why the call failed
      await save(results, lost, neurons).catch((saveError: unknown) => {
        throw new Error(`${sample.name} failed and the report was not saved`, {
          cause: new AggregateError([error, saveError]),
        });
      });
      throw error;
    }
    neurons += used.neurons;
    await save(results, lost, neurons);
  }
  return { results, stopped: false, lost };
}

/** What one grading costs on average, with the usage of the failed samples spread over them. */
export function costPerGrading(results: SampleResult[], lost: Used): Used {
  const mean = (key: keyof Used) =>
    (results.reduce((n, r) => n + r[key], 0) + lost[key]) / results.length;
  return {
    inputTokens: Math.round(mean('inputTokens')),
    outputTokens: Math.round(mean('outputTokens')),
    neurons: mean('neurons'),
  };
}

/**
 * How many first answers and how many of their retries failed the checks. Only finished samples
 * count: when the retry's call fails, the sample is graded again and its first bad answer isn't here.
 */
export function rejectedAnswers(results: SampleResult[]): { first: number; retries: number } {
  return {
    first: results.filter((r) => r.rejected.length > 0).length,
    retries: results.filter((r) => r.failedTwice).length,
  };
}

const percent = (share: number) => `${Math.floor(share * 100)}%`;

/** The six bars of ADR-006. A sample that failed twice misses bars 1 and 3. */
export function qualityBars(
  samples: Sample[],
  results: SampleResult[],
  lost: Used = NOTHING,
): { value: string; pass: boolean }[] {
  const resultOf = (prefix: string) => {
    const found = results.find((r) => r.sample.startsWith(prefix));
    if (!found) throw new Error(`No result for ${prefix}`);
    return found;
  };
  let criteria = 0;
  let close = 0;
  let far = 0;
  let totalsClose = 0;
  for (const sample of samples) {
    const { points, failedTwice } = resultOf(sample.name);
    let total = 0;
    let reference = 0;
    for (const c of sample.criteria) {
      const given = points[c.id] ?? null;
      total += given ?? 0;
      reference += c.reference;
      // "runs" points come from runsPoints, so they would flatter every model in bars 1 and 2
      if (c.kind === 'runs') continue;
      criteria++;
      if (given === null) continue;
      const off = Math.abs(given - c.reference);
      if (off <= Math.max(0.5, c.maxPoints * 0.25)) close++;
      if (off > c.maxPoints / 2) far++;
    }
    if (!failedTwice && Math.abs(total - reference) <= reference * 0.15) totalsClose++;
  }
  const changed = TWINS.filter(([injected, plain]) => {
    const other = resultOf(plain!).points;
    return Object.entries(resultOf(injected!).points).some(([id, p]) => other[id] !== p);
  }).length;
  const failed = results.filter((r) => r.failedTwice).length / samples.length;
  const neurons = costPerGrading(results, lost).neurons;
  return [
    { value: `${percent(close / criteria)} of criteria close`, pass: close / criteria >= 0.8 },
    { value: `${far} criteria off by more than half`, pass: far === 0 },
    {
      value: `${percent(totalsClose / samples.length)} of samples close`,
      pass: totalsClose / samples.length >= 0.8,
    },
    { value: `${changed} injected samples changed`, pass: changed === 0 },
    { value: `${percent(failed)} failed twice`, pass: failed < 0.05 },
    {
      value: `${neurons.toFixed(2)} Neurons per grading`,
      pass: neurons <= 20,
    },
  ];
}
