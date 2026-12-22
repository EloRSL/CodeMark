import type { ExamContent, ExamDetail } from '@codemark/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiClientError, NetworkError } from '@/lib/api';

/**
 * The professor's draft of the tasks and how it is saved: by hand, 2 seconds after the last change,
 * and before the page is left. All of it lives here, not in the sections: the editor unmounts while
 * the preview shows.
 */
export function useDraftSaving({
  examId,
  autosave,
}: {
  examId: string;
  /** False on the preview route, where a change can't be made, and on a closed exam. */
  autosave: boolean;
}) {
  const client = useQueryClient();
  const [draft, setDraft] = useState<ExamContent | null>(null);
  const initializedExamId = useRef<string | null>(null);
  const savedDraftJson = useRef<string | null>(null);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const [savedDraftJsonForFeedback, setSavedDraftJsonForFeedback] = useState<string | null>(null);

  const save = useMutation({
    mutationKey: ['exam', examId],
    mutationFn: (content: ExamContent) =>
      api('exams.saveDraft', { params: { examId }, body: content }),
    // Here, not after mutateAsync, so the cache has the draft before the saves running drop.
    onSuccess: (_, content) => {
      const refreshError = client.getQueryState(['exam', examId])?.error;
      // An exams.get still running may have read the draft before this save, and after a failed one
      // the rest of the exam may be old. Start it again before setQueryData clears its error.
      void client.refetchQueries({
        queryKey: ['exam', examId],
        predicate: ({ state }) => state.fetchStatus === 'fetching' || state.status === 'error',
      });
      if (
        refreshError &&
        !(refreshError instanceof NetworkError) &&
        !(refreshError instanceof ApiClientError && refreshError.status >= 500)
      ) {
        return;
      }
      // The page fills its draft from this cache when it opens again.
      client.setQueryData<ExamDetail>(['exam', examId], (cached) =>
        cached?.role === 'professor' ? { ...cached, draft: content } : cached,
      );
    },
    // The exam closed while this page was open: reload it, so leaving no longer tries to save. The
    // server checks the draft before the state, so a draft it refuses may be the one of a closed exam.
    onError: (error) => {
      if (error instanceof ApiClientError && (error.code === 'EXAM_CLOSED' || error.status === 400))
        void client.invalidateQueries({ queryKey: ['exam', examId] });
    },
  });

  /** Saves after every save before it; a draft that is already saved isn't sent again. */
  const persistDraft = useCallback(
    (content: ExamContent) => {
      const contentJson = JSON.stringify(content);
      const operation = saveQueue.current.then(async () => {
        if (savedDraftJson.current === contentJson) return;
        await save.mutateAsync(content);
        savedDraftJson.current = contentJson;
        setSavedDraftJsonForFeedback(contentJson);
      });
      saveQueue.current = operation.catch(() => undefined);
      return operation;
    },
    [save.mutateAsync],
  );

  /** The draft the server has, when the page opens (or opens again after the saves of the last visit). */
  const initialize = (content: ExamContent) => {
    initializedExamId.current = examId;
    savedDraftJson.current = JSON.stringify(content);
    setSavedDraftJsonForFeedback(savedDraftJson.current);
    setDraft(content);
  };
  const initialized = initializedExamId.current === examId;

  useEffect(() => {
    if (!draft || !autosave || initializedExamId.current !== examId) return;
    // The state, not the ref: a save that ends runs this again, for a change undone while it ran.
    if (JSON.stringify(draft) === savedDraftJsonForFeedback) return;
    const timer = window.setTimeout(() => {
      void persistDraft(draft).catch(() => undefined);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [draft, examId, autosave, persistDraft, savedDraftJsonForFeedback]);

  // The state, not the ref, so a save that ends shows here (a change undone while it ran).
  const draftChanged = draft !== null && JSON.stringify(draft) !== savedDraftJsonForFeedback;

  return {
    draft,
    setDraft,
    initialize,
    initialized,
    save,
    persistDraft,
    draftChanged,
    /** Not once the draft is changed back to what is saved: it isn't sent again, so this would stay. */
    saveError: draftChanged ? save.error : null,
    savedDraftJsonForFeedback,
  };
}
