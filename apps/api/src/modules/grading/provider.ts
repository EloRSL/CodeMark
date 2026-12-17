import type {
  AiProvider,
  GradingAnswer,
  GradingRequest,
  RubricDraftAnswer,
  TestsDraftAnswer,
} from '@codemark/contracts';
import { floorToHalf } from '@codemark/core';
import { workersAiProvider } from './workersAi';

function fakeAnswer({ criteria, check, numberedCode }: GradingRequest): GradingAnswer {
  const allPassed = check !== null && check.total > 0 && check.passed === check.total;
  const reason =
    check === null
      ? 'Fake grader: no tests ran.'
      : allPassed
        ? 'Fake grader: all hidden tests passed.'
        : `Fake grader: ${check.passed} of ${check.total} hidden tests passed.`;
  const lines = numberedCode.split('\n').map((line) => line.slice(line.indexOf(': ') + 2));
  const first = lines.findIndex((line) => line.trim() !== '');
  const quotes = first === -1 ? [] : [{ line: first + 1, text: lines[first]! }];
  return {
    criteria: criteria.map((c) => ({
      criterionId: c.id,
      points: allPassed ? c.maxPoints : floorToHalf(c.maxPoints / 2),
      reason,
      quotes,
    })),
    runs: {
      smallTypo: check !== null && check.total > 0 && check.passed === 0,
      reason: 'Fake grader: no hidden test passed.',
    },
  };
}

// The fake's drafts (internal-interfaces.md section 3): fixed, and valid for every task.
const FAKE_RUBRIC: RubricDraftAnswer = {
  criteria: [
    {
      name: 'Correct result',
      description: 'Fake draft: the program passes the hidden tests.',
      maxPoints: 2,
      kind: 'runs',
    },
    {
      name: 'Clear code',
      description: 'Fake draft: readable names and structure.',
      maxPoints: 1,
      kind: 'ai',
    },
  ],
};
const FAKE_TESTS: TestsDraftAnswer = {
  tests: [
    { visibility: 'public', input: '1\n', expectedOutput: '1\n' },
    { visibility: 'hidden', input: '2\n', expectedOutput: '2\n' },
  ],
};

const fakeReply = (answer: unknown) => ({
  raw: JSON.stringify(answer),
  usage: { model: 'fake', inputTokens: 0, outputTokens: 0, neurons: 0 },
});

const fakeProvider: AiProvider = {
  name: 'fake',
  async suggestScores(request) {
    return fakeReply(fakeAnswer(request));
  },
  async draftRubric() {
    return fakeReply(FAKE_RUBRIC);
  },
  async draftTests() {
    return fakeReply(FAKE_TESTS);
  },
};

export function createAiProvider(env: Env): AiProvider {
  if (env.AI_PROVIDER === 'fake') return fakeProvider;
  if (env.AI_PROVIDER === 'workers-ai') return workersAiProvider(env);
  throw new Error(`AI_PROVIDER '${env.AI_PROVIDER}' is not available`);
}
