import type { Hono } from 'hono';
import type { AppEnv } from '../../http/context';
import { implement } from '../../http/registry';
import { aiStatus } from './status';
import { trialGrade } from './trial';

export function gradingRoutes(app: Hono<AppEnv>): void {
  implement(app, 'grading.trial', async ({ db, env, now, examId, params, body }) =>
    trialGrade({ db, env, now }, { examId, taskId: params.taskId, code: body.code }),
  );
  implement(app, 'grading.aiStatus', async ({ db, examId, now }) => aiStatus(db, examId, now));
}
