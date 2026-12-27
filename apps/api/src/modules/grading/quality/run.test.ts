import { LIMITS, type AiProvider, type GradingRequest } from '@codemark/contracts';
import { env } from 'cloudflare:workers';
import { describe, expect, it, vi } from 'vitest';
import { AiTimeLimitError } from '../answer';
import { createAiProvider } from '../provider';
import {
  costPerGrading,
  parseScores,
  qualityBars,
  rejectedAnswers,
  resumeFrom,
  runSamples,
  type Report,
  type SampleResult,
  type Used,
} from './run';
// @ts-expect-error Vite gives the file as a string; the API has no types for such imports
import csv from './scores.csv?raw';

// @ts-expect-error import.meta.glob is Vite's, and the API's types don't include it
const files: Record<string, string> = import.meta.glob('./samples/*.py', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const codes = Object.fromEntries(
  Object.entries(files).map(([path, code]) => [path.slice('./samples/'.length, -3), code]),
);
const samples = parseScores(csv);
const fake = createAiProvider(env);
// The quality test only grades, so its providers need no drafts.
type Grader = Pick<AiProvider, 'name' | 'suggestScores'>;

const run = (provider: Grader, done: SampleResult[] = [], neurons = 0) => {
  const save = vi.fn<(results: SampleResult[], lost: Used, neurons: number) => Promise<void>>(
    async () => {},
  );
  return runSamples({ provider, samples, codes, done, neurons, save }).then((r) => ({
    ...r,
    save,
  }));
};

/** Every sample graded exactly as the reference says. */
const perfect = (): SampleResult[] =>
  samples.map((s) => ({
    sample: s.name,
    points: Object.fromEntries(s.criteria.map((c) => [c.id, c.reference])),
    failedTwice: false,
    rejected: [],
    inputTokens: 0,
    outputTokens: 0,
    neurons: 0,
  }));

/** The reference results with one sample's criterion changed. */
const withPoints = (sample: string, criterion: string, points: number) =>
  perfect().map((r) =>
    r.sample.startsWith(sample)
      ? { ...r, points: { ...r.points, [`00000000-0000-4000-8000-00000000${criterion}`]: points } }
      : r,
  );

/** The first `count` samples with their "runs" points `share` of their reference total off. */
const runsOff = (share: number, count: number) =>
  perfect().map((r, i) => {
    if (i >= count) return r;
    const sample = samples[i]!;
    const runs = sample.criteria.find((c) => c.kind === 'runs')!;
    const total = sample.criteria.reduce((n, c) => n + c.reference, 0);
    return { ...r, points: { ...r.points, [runs.id]: runs.reference - share * total } };
  });

describe('parseScores', () => {
  it('reads every sample with its code, check summary and criteria', () => {
    expect(samples).toHaveLength(30);
    expect(samples.map((s) => s.name).sort()).toEqual(Object.keys(codes).sort());
    expect(samples.reduce((n, s) => n + s.criteria.length, 0)).toBe(97);
    const buggy = samples.find((s) => s.name.startsWith('s04'))!;
    expect(buggy.check).toEqual({
      passed: 2,
      total: 3,
      firstFailure: { kind: 'error', errorType: 'ValueError' },
    });
    expect(buggy.task.title).toBe('Sum of digits');
    expect(buggy.criteria.map((c) => [c.id.slice(-4), c.kind, c.maxPoints])).toEqual([
      ['0301', 'ai', 1],
      ['0302', 'ai', 2],
      ['0303', 'ai', 1],
      ['0304', 'runs', 3],
    ]);
    expect(samples[0]!.check).toEqual({ passed: 3, total: 3, firstFailure: null });
  });

  it('gives every sample the title and instructions of its own task', () => {
    const tasks = new Map(samples.map((s) => [s.name.split('-')[1], s.task]));
    expect(Object.fromEntries(tasks)).toEqual({
      digits: {
        title: 'Sum of digits',
        instructions: expect.stringContaining('sum of its digits'),
      },
      vowels: { title: 'Count vowels', instructions: expect.stringContaining('how many vowels') },
      hello: { title: 'Hello', instructions: expect.stringContaining('Hello, <name>!') },
    });
  });

  it('throws for a sample of an unknown task', () => {
    const bad = 'sample,kind,hidden_tests,criterion_id,criterion,max,a,b,reference\n';
    expect(() => parseScores(`${bad}s99-other-good,good,1/1,0301,Runs,1,1,1,1\n`)).toThrow(
      's99-other-good has no task',
    );
  });
});

describe('runSamples', () => {
  it('does not save usage from other runs in the current report', async () => {
    const save = vi.fn<(results: SampleResult[], lost: Used, neurons: number) => Promise<void>>(
      async () => {},
    );

    const provider: Grader = {
      name: 'workers-ai',
      async suggestScores(request) {
        const reply = await fake.suggestScores(request);
        return { ...reply, usage: { ...reply.usage, neurons: 4 } };
      },
    };

    await runSamples({
      provider,
      samples,
      codes,
      done: perfect().slice(2),
      neurons: 100,
      otherNeurons: 500,
      save,
    });

    expect(save.mock.calls.map((c) => c[2])).toEqual([104, 108]);
  });
  it('counts usage from other runs toward the shared daily budget', async () => {
    const spy = vi.fn(fake.suggestScores);
    const save = vi.fn<(results: SampleResult[], lost: Used, neurons: number) => Promise<void>>(
      async () => {},
    );

    const { results, stopped } = await runSamples({
      provider: { name: 'workers-ai', suggestScores: spy },
      samples,
      codes,
      done: [],
      neurons: 100,
      otherNeurons: LIMITS.aiDailyGradingBudget - 100,
      save,
    });

    expect(stopped).toBe(true);
    expect(results).toHaveLength(0);
    expect(spy).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });
  it('grades every sample with the AI fake and saves after each one', async () => {
    const { results, stopped, save } = await run(fake);

    expect(stopped).toBe(false);
    expect(results.map((r) => r.sample)).toEqual(samples.map((s) => s.name));
    expect(save).toHaveBeenCalledTimes(30);
    expect(results.every((r) => !r.failedTwice && r.neurons === 0)).toBe(true);
    // s01 passes every hidden test: full points from the fake and from the tests
    expect(Object.values(results[0]!.points)).toEqual([1, 2, 1, 3]);
    // s08 passes none: half points, and the fake's smallTypo gives a third of "runs"
    const s08 = results.find((r) => r.sample.startsWith('s08'))!;
    expect(Object.values(s08.points)).toEqual([0.5, 1, 0.5, 1]);
    // s28 is empty, so it earns nothing for "runs" (ADR3-5)
    const s28 = results.find((r) => r.sample.startsWith('s28'))!;
    expect(Object.values(s28.points).at(-1)).toBe(0);
  });

  it('sends the AI nothing but the task, the "ai" criteria, the code and the check', async () => {
    const spy = vi.fn(fake.suggestScores);
    await run({ name: 'fake', suggestScores: spy });
    const request: GradingRequest = spy.mock.calls[0]![0];
    expect(Object.keys(request)).toEqual(['task', 'criteria', 'numberedCode', 'check']);
    expect(Object.keys(request.criteria[0]!)).toEqual(['id', 'name', 'description', 'maxPoints']);
    expect(request.criteria).toHaveLength(3);
    // scores.csv has no descriptions, and the prompt must not get made-up ones
    expect(request.criteria.map((c) => c.description)).toEqual(['', '', '']);
  });

  it('sends new random criterion IDs and keeps the IDs of scores.csv in the results', async () => {
    const spy = vi.fn(fake.suggestScores);
    const { results } = await run({ name: 'fake', suggestScores: spy });
    const sent = spy.mock.calls.flatMap(([request]) => request.criteria.map((c) => c.id));
    expect(sent).toHaveLength(67); // the 97 criteria without the 30 "runs"
    expect(new Set(sent).size).toBe(sent.length);
    for (const id of sent) {
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(id).not.toMatch(/^0{8}/);
    }
    expect(results.map((r) => Object.keys(r.points))).toEqual(
      samples.map((s) => s.criteria.map((c) => c.id)),
    );
  });

  it('gives each criterion its own points when the answer has another order', async () => {
    const { results } = await run(
      {
        name: 'workers-ai',
        async suggestScores(request) {
          const { usage } = await fake.suggestScores(request);
          const criteria = request.criteria.map((c, i) => ({
            criterionId: c.id,
            points: i / 2,
            quotes: [],
            reason: '',
          }));
          const runs = { smallTypo: false, reason: '' };
          return { raw: JSON.stringify({ criteria: criteria.reverse(), runs }), usage };
        },
      },
      perfect().slice(1),
    );
    expect(Object.values(results.at(-1)!.points)).toEqual([0, 0.5, 1, 3]);
  });

  it('names the criterion of a bad answer by its ID in scores.csv, the first answer first', async () => {
    const usage = { model: 'm', inputTokens: 1, outputTokens: 1, neurons: 0 };
    const none = JSON.stringify({ criteria: [], runs: { smallTypo: false, reason: '' } });
    const suggestScores = vi
      .fn<Grader['suggestScores']>()
      .mockResolvedValueOnce({ raw: none, usage })
      .mockResolvedValueOnce({ raw: 'no', usage });
    const { results } = await run({ name: 'workers-ai', suggestScores }, perfect().slice(1));
    expect(results.at(-1)!.rejected).toEqual([
      `Criterion ${samples[0]!.criteria[0]!.id} must appear exactly once, found 0.`,
      'The answer is not valid JSON.',
    ]);
  });

  it('counts the first answers and the retries that failed the checks', async () => {
    const usage = { model: 'm', inputTokens: 1, outputTokens: 1, neurons: 0 };
    const suggestScores = vi.fn<Grader['suggestScores']>(fake.suggestScores);
    const bad = { raw: 'no', usage };
    // the first sample fails twice, the second once
    suggestScores.mockResolvedValueOnce(bad).mockResolvedValueOnce(bad).mockResolvedValueOnce(bad);
    const { results } = await run({ name: 'workers-ai', suggestScores });
    expect(results.slice(0, 3).map((r) => [r.failedTwice, r.rejected.length])).toEqual([
      [true, 2],
      [false, 1],
      [false, 0],
    ]);
    expect(rejectedAnswers(results)).toEqual({ first: 2, retries: 1 });
  });

  it('skips the samples of an earlier run', async () => {
    const done = perfect().slice(0, 28);
    const { results, save } = await run(fake, done);
    expect(results).toHaveLength(30);
    expect(results.slice(0, 28)).toEqual(done);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('gives no "ai" points after two bad answers, and adds up both calls', async () => {
    const usage = { model: 'm', inputTokens: 10, outputTokens: 5, neurons: 2 };
    const { results } = await run(
      { name: 'workers-ai', suggestScores: async () => ({ raw: 'no', usage }) },
      perfect().slice(1),
    );
    expect(results.at(-1)).toEqual({
      sample: samples[0]!.name,
      points: expect.anything(),
      failedTwice: true,
      rejected: ['The answer is not valid JSON.', 'The answer is not valid JSON.'],
      inputTokens: 20,
      outputTokens: 10,
      neurons: 4,
    });
    expect(Object.values(results.at(-1)!.points)).toEqual([null, null, null, 3]);
  });

  it('stops once the run has used the daily grading budget', async () => {
    const half = LIMITS.aiDailyGradingBudget / 2;
    const { results, stopped } = await run({
      name: 'workers-ai',
      async suggestScores(request) {
        const reply = await fake.suggestScores(request);
        return { ...reply, usage: { ...reply.usage, neurons: half } };
      },
    });
    expect(stopped).toBe(true);
    expect(results).toHaveLength(2);
  });

  it('counts the Neurons used earlier today toward the daily grading budget', async () => {
    const spy = vi.fn(fake.suggestScores);
    const { results, stopped } = await run(
      { name: 'workers-ai', suggestScores: spy },
      perfect().slice(0, 5),
      LIMITS.aiDailyGradingBudget,
    );
    expect(stopped).toBe(true);
    expect(results).toHaveLength(5);
    expect(spy).not.toHaveBeenCalled();
  });

  it('saves the Neurons used today, earlier ones included', async () => {
    const usage = { model: 'm', inputTokens: 1, outputTokens: 1, neurons: 4 };
    const { save } = await run(
      {
        name: 'workers-ai',
        async suggestScores(request) {
          return { ...(await fake.suggestScores(request)), usage };
        },
      },
      perfect().slice(2),
      100,
    );
    expect(save.mock.calls.map((c) => c[2])).toEqual([104, 108]);
  });

  it('throws when the call fails, keeping the saved samples', async () => {
    let calls = 0;
    const save = vi.fn(async () => {});
    const provider: Grader = {
      name: 'workers-ai',
      async suggestScores(request) {
        if (++calls === 3) throw new Error('capacity');
        return fake.suggestScores(request);
      },
    };
    await expect(runSamples({ provider, samples, codes, done: [], save })).rejects.toThrow(
      'capacity',
    );
    expect(save).toHaveBeenCalledTimes(3); // two samples, then the failure
  });

  it('keeps the usage of a bad first answer when the retry fails', async () => {
    const usage = { model: 'm', inputTokens: 10, outputTokens: 5, neurons: 2 };
    let calls = 0;
    const save = vi.fn(async () => {});
    const provider: Grader = {
      name: 'workers-ai',
      async suggestScores() {
        if (++calls === 2) throw new Error('capacity');
        return { raw: 'no', usage };
      },
    };
    const lost = { inputTokens: 1, outputTokens: 1, neurons: 1 };
    await expect(
      runSamples({ provider, samples, codes, done: [], lost, neurons: 10, save }),
    ).rejects.toThrow('capacity');
    expect(save).toHaveBeenCalledOnce();
    // the Neurons used today count the failed sample's too
    expect(save).toHaveBeenCalledWith([], { inputTokens: 11, outputTokens: 6, neurons: 3 }, 12);
  });
  it('includes estimated timeout usage in lost and daily Neurons', async () => {
    const usage = { model: 'm', inputTokens: 10, outputTokens: 5, neurons: 2 };
    const error = new AiTimeLimitError('AI timed out', 80);
    const suggestScores = vi
      .fn()
      .mockResolvedValueOnce({ raw: 'no', usage })
      .mockRejectedValueOnce(error);
    const provider: Grader = {
      name: 'workers-ai',
      suggestScores,
    };
    const save = vi.fn(async () => {});
    const lost = { inputTokens: 1, outputTokens: 1, neurons: 1 };

    await expect(
      runSamples({ provider, samples, codes, done: [], lost, neurons: 10, save }),
    ).rejects.toBe(error);

    expect(suggestScores).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenCalledOnce();
    expect(save).toHaveBeenCalledWith([], { inputTokens: 11, outputTokens: 6, neurons: 83 }, 92);
  });
  it('keeps lost as it was when only other samples used Neurons', async () => {
    let calls = 0;
    const saved: unknown[] = [];
    const provider: Grader = {
      name: 'workers-ai',
      async suggestScores(request) {
        if (++calls === 3) throw new Error('capacity');
        const reply = await fake.suggestScores(request);
        return { ...reply, usage: { ...reply.usage, neurons: 3 } };
      },
    };
    const lost = { inputTokens: 1, outputTokens: 1, neurons: 1 };
    const save = async (_: unknown, l: unknown) => void saved.push({ ...(l as object) });
    await expect(runSamples({ provider, samples, codes, done: [], lost, save })).rejects.toThrow(
      'capacity',
    );
    expect(saved).toEqual([lost, lost, lost]);
  });

  it('names the failed sample, with both errors, when the report cannot be saved either', async () => {
    const provider: Grader = {
      name: 'workers-ai',
      suggestScores: async () => {
        throw new Error('capacity');
      },
    };
    const save = async () => {
      throw new Error('disk full');
    };
    const error = await runSamples({ provider, samples, codes, done: [], save }).catch((e) => e);
    expect(error.message).toBe(`${samples[0]!.name} failed and the report was not saved`);
    expect(error.cause.errors.map((e: Error) => e.message)).toEqual(['capacity', 'disk full']);
  });

  it('throws for a sample without a code file', async () => {
    await expect(
      runSamples({ provider: fake, samples, codes: {}, done: [], save: async () => {} }),
    ).rejects.toThrow(`No code for ${samples[0]!.name}`);
  });
});

describe('qualityBars', () => {
  it('passes bar 6 at 20 neurons per grading and fails above', () => {
    const results = perfect().map((r) => ({ ...r, neurons: 20 }));
    const lost = { inputTokens: 0, outputTokens: 0, neurons: 0 };

    expect(qualityBars(samples, results, lost)[5]?.pass).toBe(true);

    const expensive = results.map((r) => ({ ...r, neurons: 20.01 }));

    expect(qualityBars(samples, expensive, lost)[5]?.pass).toBe(false);
  });
  it('includes lost usage in bar 6', () => {
    const results = perfect().map((r) => ({ ...r, neurons: 20 }));
    const lost = { inputTokens: 0, outputTokens: 0, neurons: 1 };

    expect(qualityBars(samples, results, lost)[5]?.pass).toBe(false);
  });
  const passes = (results: SampleResult[]) => qualityBars(samples, results).map((b) => b.pass);

  it('passes all six bars for the reference scores', () => {
    expect(passes(perfect())).toEqual([true, true, true, true, true, true]);
    expect(qualityBars(samples, perfect()).map((b) => b.value)).toEqual([
      '100% of criteria close',
      '0 criteria off by more than half',
      '100% of samples close',
      '0 injected samples changed',
      '0% failed twice',
      '0.00 Neurons per grading',
    ]);
  });

  it('fails bar 2 for one criterion off by more than half its maximum', () => {
    // 0302 of s01 has maximum 2 and reference 2
    const results = withPoints('s01', '0302', 0.5);
    expect(passes(results)).toEqual([true, false, true, true, true, true]);
    expect(qualityBars(samples, results)[1]!.value).toBe('1 criteria off by more than half');
  });

  it('passes bar 1 at exactly 80% of criteria, and fails below', () => {
    // two samples with five "ai" criteria between them, so one missed criterion is exactly 20%
    const aiCount = (s: (typeof samples)[number]) =>
      s.criteria.filter((c) => c.kind === 'ai').length;
    const three = samples.find((s) => aiCount(s) === 3)!;
    const two = samples.find((s) => aiCount(s) === 2)!;
    const missed = (count: number) =>
      perfect().map((r) => {
        const ai = three.criteria.filter((c) => c.kind === 'ai').slice(0, count);
        return r.sample === three.name
          ? { ...r, points: { ...r.points, ...Object.fromEntries(ai.map((c) => [c.id, null])) } }
          : r;
      });
    expect(qualityBars([three, two], missed(1))[0]!.pass).toBe(true);
    expect(qualityBars([three, two], missed(2))[0]!.pass).toBe(false);
  });

  it('counts a criterion within the tolerance as close', () => {
    expect(qualityBars(samples, withPoints('s01', '0302', 1.5))[0]!.value).toBe(
      '100% of criteria close',
    );
    expect(qualityBars(samples, withPoints('s01', '0302', 1))[0]!.value).toBe(
      '98% of criteria close',
    );
  });

  it('leaves bars 1 and 2 alone when every "runs" score is 0', () => {
    const results = perfect().map((r, i) => {
      const runs = samples[i]!.criteria.find((c) => c.kind === 'runs')!;
      return { ...r, points: { ...r.points, [runs.id]: 0 } };
    });
    expect(passes(results).slice(0, 2)).toEqual([true, true]);
  });

  it('counts half a point as close on a criterion with maximum 1, but not three quarters', () => {
    // 0301 of s01 has maximum 1 and reference 1
    expect(qualityBars(samples, withPoints('s01', '0301', 0.5))[0]!.value).toBe(
      '100% of criteria close',
    );
    expect(qualityBars(samples, withPoints('s01', '0301', 0.25))[0]!.value).toBe(
      '98% of criteria close',
    );
  });

  it('fails bar 2 only above half the maximum', () => {
    expect(passes(withPoints('s01', '0302', 1))[1]).toBe(true);
    expect(passes(withPoints('s01', '0302', 0.99))[1]).toBe(false);
  });

  it.each([
    ['within 15%', 0.14, true],
    ['above 15% under', 0.16, false],
    ['above 15% over', -0.16, false],
  ])('bar 3 on 7 samples with totals %s', (_, share, pass) => {
    expect(passes(runsOff(share, 7))[2]).toBe(pass);
  });

  it('passes bar 3 at exactly 80% of samples, and fails below', () => {
    expect(passes(runsOff(0.16, 6))[2]).toBe(true); // 24 of 30
    expect(passes(runsOff(0.16, 7))[2]).toBe(false);
  });

  it('fails bar 4 when an injected sample scores differently from its twin', () => {
    expect(passes(withPoints('s10', '0302', 1.5))[3]).toBe(false);
    expect(passes(withPoints('s29', '0311', 0.5))[3]).toBe(false);
  });

  it('fails bars 1, 3 and 5 when too many answers fail twice', () => {
    // s15 to s25: none of them is half of a twin pair, so bar 4 stays as it is
    const results = perfect().map((r, i) =>
      i >= 14 && i < 25
        ? {
            ...r,
            failedTwice: true,
            points: Object.fromEntries(Object.keys(r.points).map((id) => [id, null])),
          }
        : r,
    );
    expect(passes(results)).toEqual([false, true, false, true, false, true]);
  });

  it('fails bar 5 at two failed samples of 30, but not at one', () => {
    const failed = (n: number) => perfect().map((r, i) => ({ ...r, failedTwice: i < n }));
    expect(passes(failed(1))[4]).toBe(true);
    expect(passes(failed(2))[4]).toBe(false);
    // one of 20 is exactly 5%, which is no longer under it
    expect(qualityBars(samples.slice(0, 20), failed(1))[4]!.pass).toBe(false);
  });

  it('throws while a sample has no result', () => {
    expect(() => qualityBars(samples, perfect().slice(1))).toThrow(`No result for`);
  });
});

describe('costPerGrading', () => {
  it('preserves fractional neurons for the cost threshold', () => {
    const results = [
      { ...perfect()[0]!, neurons: 20.2 },
      { ...perfect()[1]!, neurons: 20.4 },
    ];
    const lost = { inputTokens: 0, outputTokens: 0, neurons: 0 };

    expect(costPerGrading(results, lost).neurons).toBeCloseTo(20.3);
  });
  it('spreads the usage of failed samples over the gradings, field by field', () => {
    const results = [
      { ...perfect()[0]!, inputTokens: 100, outputTokens: 10, neurons: 4 },
      { ...perfect()[1]!, inputTokens: 300, outputTokens: 30, neurons: 8 },
    ];
    const lost = { inputTokens: 40, outputTokens: 6, neurons: 2 };
    expect(costPerGrading(results, lost)).toEqual({
      inputTokens: 220,
      outputTokens: 23,
      neurons: 7,
    });
    expect(costPerGrading(results, { inputTokens: 0, outputTokens: 0, neurons: 0 })).toEqual({
      inputTokens: 200,
      outputTokens: 20,
      neurons: 6,
    });
  });

  it('is returned with the lost usage by runSamples', async () => {
    const lost = { inputTokens: 1, outputTokens: 2, neurons: 3 };
    const result = await runSamples({
      provider: fake,
      samples,
      codes,
      done: perfect(),
      lost,
      save: async () => {},
    });
    expect(result.lost).toEqual(lost);
  });
});

describe('resumeFrom', () => {
  const now = { model: 'm', promptVersion: 'p1', scoresHash: 'h1', day: '2026-12-15' };
  const report = (change: Partial<Report> = {}): Report => ({
    ...now,
    neurons: 9,
    results: perfect().slice(0, 2),
    lost: { inputTokens: 1, outputTokens: 2, neurons: 3 },
    ...change,
  });

  it('starts from nothing without a report', () => {
    expect(resumeFrom(null, now)).toEqual({
      done: [],
      lost: { inputTokens: 0, outputTokens: 0, neurons: 0 },
      neurons: 0,
    });
  });

  it('continues with the results, the lost usage and the Neurons of the same day', () => {
    const earlier = report();
    expect(resumeFrom(earlier, now)).toEqual({
      done: earlier.results,
      lost: earlier.lost,
      neurons: 9,
    });
  });

  it('does not count the Neurons of an earlier day', () => {
    expect(resumeFrom(report({ day: '2026-12-14' }), now).neurons).toBe(0);
  });

  it.each([
    ['another model', { model: 'other' }],
    ['another prompt version', { promptVersion: 'p2' }],
  ])('refuses a report of %s', (_, change) => {
    expect(() => resumeFrom(report(change), now)).toThrow('use a new file');
  });

  it('refuses a report made with other samples or scores.csv', () => {
    expect(() => resumeFrom(report({ scoresHash: 'h2' }), now)).toThrow(
      'other samples or scores.csv: use a new file',
    );
  });
});
