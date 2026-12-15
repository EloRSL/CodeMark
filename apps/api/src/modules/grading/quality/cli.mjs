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
import { costPerGrading, parseScores, qualityBars, runSamples } from './run.ts';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const [model, out] = process.argv.slice(2);
if (!model || !out || (model !== 'fake' && !MODEL_PRICES[model])) {
  console.error(`Usage: cli.mjs <fake or model> <report.json>\n${Object.keys(MODEL_PRICES)}`);
  process.exit(1);
}
const report = resolve(out);
const earlier = existsSync(report) ? JSON.parse(readFileSync(report, 'utf8')) : null;
if (earlier && (earlier.model !== model || earlier.promptVersion !== PROMPT_VERSION)) {
  throw new Error(
    `${report} holds ${earlier.model} with prompt ${earlier.promptVersion}: use a new file`,
  );
}

const scores = readFileSync(here('./scores.csv'), 'utf8');
const codes = Object.fromEntries(
  readdirSync(here('./samples')).map((file) => [
    file.slice(0, -'.py'.length),
    readFileSync(here(`./samples/${file}`), 'utf8'),
  ]),
);
// the fixtures the report was graded from: scores.csv and the code of every sample
const scoresHash = createHash('sha256')
  .update(JSON.stringify([scores, Object.entries(codes).sort()]))
  .digest('hex');
if (earlier && earlier.scoresHash !== scoresHash) {
  throw new Error(`${report} was made with other samples or scores.csv: use a new file`);
}
const today = new Date().toISOString().slice(0, 10);
// shortcut: a run that crosses UTC midnight counts all its Neurons for its first day
const spentToday = earlier?.day === today ? earlier.neurons : 0;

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
    done: earlier?.results ?? [],
    lost: earlier?.lost,
    neurons: spentToday,
    save: async (results, lost, neurons) => {
      const saved = {
        model,
        promptVersion: PROMPT_VERSION,
        scoresHash,
        day: today,
        neurons,
        results,
        lost,
      };
      writeFileSync(report, `${JSON.stringify(saved, null, 2)}\n`);
      console.log(`${results.length}/${samples.length} ${results.at(-1)?.sample ?? ''}`);
    },
  });
  if (stopped) {
    console.log('The daily grading budget is used up. Run the same command on the next UTC day.');
  } else {
    const cost = costPerGrading(results, lost);
    qualityBars(samples, results).forEach((bar, i) =>
      console.log(`Bar ${i + 1}: ${bar.pass ? 'pass' : 'FAIL'} (${bar.value})`),
    );
    console.log(
      `Per grading: ${cost.inputTokens} input tokens, ${cost.outputTokens} output tokens, ${cost.neurons} Neurons (failed samples included: ${lost.neurons} Neurons in all)`,
    );
  }
} finally {
  await proxy?.dispose();
}
