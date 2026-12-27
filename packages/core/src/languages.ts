import type { Language } from '@codemark/contracts';

/** A task without a language is a Python task. */
export const languageOf = (task: { language?: Language | undefined }): Language =>
  task.language ?? 'python';
