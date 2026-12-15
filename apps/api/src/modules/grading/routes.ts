import type { Hono } from 'hono';
import type { AppEnv } from '../../http/context';
import { implement } from '../../http/registry';
import { aiStatus } from './status';

export function gradingRoutes(app: Hono<AppEnv>): void {
  implement(app, 'grading.aiStatus', async ({ db, examId, now }) => aiStatus(db, examId, now));
}
