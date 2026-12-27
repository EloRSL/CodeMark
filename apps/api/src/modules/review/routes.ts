import type { Hono } from 'hono';
import type { AppEnv } from '../../http/context';
import { implement } from '../../http/registry';
import { confirmAll, confirmScore } from './confirm';
import { reviewQueue, submissionReview } from './queue';
import { myResults, releaseResults } from './release';
import { examStatistics } from './statistics';

export function reviewRoutes(app: Hono<AppEnv>): void {
  implement(app, 'review.queue', async ({ db, examId, query, now }) =>
    reviewQueue(db, { examId, filter: query.filter, cursor: query.cursor, now }),
  );
  implement(app, 'review.submission', async ({ db, examId, params }) =>
    submissionReview(db, { examId, submissionId: params.submissionId }),
  );
  implement(app, 'review.confirm', async ({ db, examId, user, params, body, now }) =>
    confirmScore(db, {
      examId,
      scoreRecordId: params.scoreRecordId,
      professorId: user.id,
      body,
      now,
    }),
  );
  implement(app, 'review.confirmAll', async ({ db, examId, user, params, now }) =>
    confirmAll(db, { examId, submissionId: params.submissionId, professorId: user.id, now }),
  );
  implement(app, 'review.release', async ({ db, examId, user, now }) =>
    releaseResults(db, { examId, professorId: user.id, now }),
  );
  implement(app, 'review.statistics', async ({ db, examId, now }) =>
    examStatistics(db, { examId, now }),
  );
  implement(app, 'review.myResults', async ({ db, examId, user, now }) =>
    myResults(db, { examId, studentId: user.id, now }),
  );
}
