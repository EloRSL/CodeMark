import type { Hono } from 'hono';
import type { AppEnv } from '../../http/context';
import { implement } from '../../http/registry';
import { aiStatus } from './status';
import { trialGrade } from './trial';

export function gradingRoutes(app: Hono<AppEnv>): void {
  implement(app, 'grading.trial', async ({ c, db, env, now, examId, params, body }) => {
    const trial = trialGrade({ db, env, now }, { examId, taskId: params.taskId, code: body.code });
    // a closed tab must not stop the AI call before it is recorded (api.md #26 rule 3); the
    // answer to the request reports a failure, so waitUntil needn't
    c.executionCtx.waitUntil(trial.catch(() => {}));
    return trial;
  });
  implement(app, 'grading.aiStatus', async ({ db, examId, now }) => aiStatus(db, examId, now));
}
