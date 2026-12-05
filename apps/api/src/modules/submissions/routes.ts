import type { Hono } from 'hono';
import type { AppEnv } from '../../http/context';
import { implement } from '../../http/registry';
import { submitRecheck } from './recheck';
import { createSubmission, listMyReceipts } from './service';

export function submissionRoutes(app: Hono<AppEnv>): void {
  // 6. The response is only the receipt (S20).
  implement(app, 'submissions.create', async ({ db, user, examId, params, body, now }) =>
    createSubmission(db, { examId, taskId: params.taskId, studentId: user.id, body, now }),
  );
  implement(app, 'submissions.mine', async ({ db, user, examId }) =>
    listMyReceipts(db, examId, user.id),
  );

  implement(app, 'recheck.submit', async ({ db, user, examId, body, now }) =>
    submitRecheck(db, { examId, professorId: user.id, body, now }),
  );
}
