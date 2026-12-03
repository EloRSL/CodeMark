// Every module's tables, for drizzle-kit and for read-only joins (DM-4, G3).
// Each module adds its own line when it adds its schema.ts.
export * from '../modules/accounts/schema';
export * from '../modules/platform/schema';
export * from '../modules/exams/schema';
export * from '../modules/review/schema';
export * from '../modules/submissions/schema';
export * from '../modules/grading/schema';
