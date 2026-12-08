import { LIMITS, type AiProvider, type GradingRequest } from '@codemark/contracts';
import { env } from 'cloudflare:workers';
import { describe, expect, it, vi } from 'vitest';
import { createAiProvider } from '../provider';
import { parseScores, qualityBars, runSamples, type SampleResult } from './run';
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

const run = (provider: AiProvider, done: SampleResult[] = []) => {
  const save = vi.fn(async () => {});
  return runSamples({ provider, samples, codes, done, save }).then((r) => ({ ...r, save }));
};

/** Every sample graded exactly as the reference says. */
const perfect = (): SampleResult[] =>
  samples.map((s) => ({
    sample: s.name,
    points: Object.fromEntries(s.criteria.map((c) => [c.id, c.reference])),
    failedTwice: false,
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

  it('throws for a sample of an unknown task', () => {
    const bad = 'sample,kind,hidden_tests,criterion_id,criterion,max,a,b,reference\n';
    expect(() => parseScores(`${bad}s99-other-good,good,1/1,0301,Runs,1,1,1,1\n`)).toThrow(
      's99-other-good has no task',
    );
  });
});

describe('runSamples', () => {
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

  it('throws when the call fails, keeping the saved samples', async () => {
    let calls = 0;
    const save = vi.fn(async () => {});
    const provider: AiProvider = {
      name: 'workers-ai',
      async suggestScores(request) {
        if (++calls === 3) throw new Error('capacity');
        return fake.suggestScores(request);
      },
    };
    await expect(runSamples({ provider, samples, codes, done: [], save })).rejects.toThrow(
      'capacity',
    );
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('throws for a sample without a code file', async () => {
    await expect(
      runSamples({ provider: fake, samples, codes: {}, done: [], save: async () => {} }),
    ).rejects.toThrow(`No code for ${samples[0]!.name}`);
  });
});

describe('qualityBars', () => {
  const passes = (results: SampleResult[]) => qualityBars(samples, results).map((b) => b.pass);

  it('passes all five bars for the reference scores', () => {
    expect(passes(perfect())).toEqual([true, true, true, true, true]);
    expect(qualityBars(samples, perfect()).map((b) => b.value)).toEqual([
      '100% of criteria close',
      '0 criteria off by more than half',
      '100% of samples close',
      '0 injected samples changed',
      '0% failed twice',
    ]);
  });

  it('fails bar 2 for one criterion off by more than half its maximum', () => {
    // 0302 of s01 has maximum 2 and reference 2
    expect(passes(withPoints('s01', '0302', 0.5))).toEqual([true, false, true, true, true]);
  });

  it('counts a criterion within the tolerance as close', () => {
    expect(qualityBars(samples, withPoints('s01', '0302', 1.5))[0]!.value).toBe(
      '100% of criteria close',
    );
    expect(qualityBars(samples, withPoints('s01', '0302', 1))[0]!.value).toBe(
      '98% of criteria close',
    );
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
    expect(passes(results)).toEqual([false, true, false, true, false]);
  });

  it('fails bar 5 at two failed samples of 30, but not at one', () => {
    const failed = (n: number) => perfect().map((r, i) => ({ ...r, failedTwice: i < n }));
    expect(passes(failed(1))[4]).toBe(true);
    expect(passes(failed(2))[4]).toBe(false);
  });

  it('throws while a sample has no result', () => {
    expect(() => qualityBars(samples, perfect().slice(1))).toThrow(`No result for`);
  });
});
