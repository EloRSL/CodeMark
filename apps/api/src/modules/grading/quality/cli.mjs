// Runs the quality test for one candidate model; README.md says how. A thin shell around run.ts,
// in plain JavaScript because the API's type check has no Node types.
import console from 'node:console';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { PROMPT_VERSION } from '../prompt.ts';
import { createAiProvider } from '../provider.ts';
import { MODEL_PRICES } from '../workersAi.ts';
import {
  costPerGrading,
  parseScores,
  qualityBars,
  rejectedAnswers,
  resumeFrom,
  runSamples,
} from './run.ts';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const [model, out, mode] = process.argv.slice(2);
const longSample = mode === '--long';
if (mode !== undefined && !longSample) {
  throw new Error(`Unknown mode: ${mode}`);
}
const rawOtherNeurons = process.env.AI_OTHER_NEURONS;
if (model !== 'fake' && !rawOtherNeurons?.trim()) {
  throw new Error('Set AI_OTHER_NEURONS before running a real AI model');
}
const otherNeurons = Number(rawOtherNeurons ?? 0);
if (!Number.isFinite(otherNeurons) || otherNeurons < 0) {
  throw new Error('AI_OTHER_NEURONS must be a non-negative number');
}
if (!model || !out || (model !== 'fake' && !MODEL_PRICES[model])) {
  console.error(
    `Usage: cli.mjs <fake or model> <report.json> [--long]\n${Object.keys(MODEL_PRICES)}`,
  );
  process.exit(1);
}
const report = resolve(out);
const earlier = existsSync(report) ? JSON.parse(readFileSync(report, 'utf8')) : null;

const allScores = readFileSync(here('./scores.csv'), 'utf8');
const scores = longSample
  ? allScores
      .split(/\r?\n/)
      .filter((line, i) => i === 0 || line.startsWith('s03-digits-good-for,'))
      .join('\n')
  : allScores;
const codes = Object.fromEntries(
  readdirSync(here('./samples')).map((file) => [
    file.slice(0, -'.py'.length),
    readFileSync(here(`./samples/${file}`), 'utf8'),
  ]),
);
if (longSample) {
  codes['s03-digits-good-for'] = readFileSync(here('./long-sample.py'), 'utf8');
}
// the fixtures the report was graded from: scores.csv and the code of every sample
const scoresHash = createHash('sha256')
  .update(JSON.stringify([scores, Object.entries(codes).sort()]))
  .digest('hex');
const now = {
  model,
  promptVersion: PROMPT_VERSION,
  scoresHash,
  day: new Date().toISOString().slice(0, 10),
};
// throws for a report of another test; the message names the file
const resumed = (() => {
  try {
    return resumeFrom(earlier, now);
  } catch (error) {
    throw new Error(`${report}: ${error.message}`, { cause: error });
  }
})();

const samples = parseScores(scores);

let proxy;
let env = { AI_PROVIDER: 'fake' };
if (model !== 'fake') {
  const { getPlatformProxy } = await import('wrangler');
  proxy = await getPlatformProxy({ configPath: here('./wrangler.toml') });
  env = { AI_PROVIDER: 'workers-ai', AI_MODEL: model, AI: proxy.env.AI };
}

try {
  const { results, stopped, lost } = await runSamples({
    provider: createAiProvider(env),
    samples,
    codes,
    ...resumed,
    otherNeurons,
    save: async (results, lost, neurons) => {
      writeFileSync(report, `${JSON.stringify({ ...now, neurons, results, lost }, null, 2)}\n`);
      console.log(`${results.length}/${samples.length} ${results.at(-1)?.sample ?? ''}`);
    },
  });
  if (stopped) {
    console.log('The daily grading budget is used up. Run the same command on the next UTC day.');
  } else {
    const cost = costPerGrading(results, lost);
    if (!longSample) {
      qualityBars(samples, results, lost).forEach((bar, i) =>
        console.log(`Bar ${i + 1}: ${bar.pass ? 'pass' : 'FAIL'} (${bar.value})`),
      );
    }
    const { first, retries } = rejectedAnswers(results);
    console.log(
      `Failed the checks: ${first} of ${results.length} first answers, ${retries} of ${first} retries`,
    );
    console.log(
      `Per grading: ${cost.inputTokens} input tokens, ${cost.outputTokens} output tokens, ${cost.neurons} Neurons (failed samples included: ${lost.neurons} Neurons in all)`,
    );
  }
} finally {
  await proxy?.dispose();
}
