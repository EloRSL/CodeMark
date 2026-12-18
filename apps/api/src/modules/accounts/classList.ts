import type { ClassListBody, ClassListResponse } from '@codemark/contracts';
import { eq, sql } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { classList } from './schema';

/** api.md #8: replaces the exam's whole class list; `[]` removes it. Members stay members. */
export async function replaceClassList(
  db: Db,
  examId: string,
  { enrolmentNos }: ClassListBody,
): Promise<ClassListResponse> {
  const distinct = [...new Set(enrolmentNos)];
  // One statement for up to LIMITS.classListMax numbers: they arrive as one JSON parameter, as D1
  // allows only 100 bound parameters per statement.
  await db.batch([
    db.delete(classList).where(eq(classList.examId, examId)),
    db
      .insert(classList)
      .select(sql`SELECT ${examId}, value FROM json_each(${JSON.stringify(distinct)})`),
  ]);
  return { count: distinct.length };
}
