import type { ExamContent, ExamDetail, ExamForProfessor } from '@codemark/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiClientError, NetworkError } from '@/lib/api';

/** Another tab or another person saved a newer draft than the one this page started from. */
export const isConflict = (error: unknown) =>
  error instanceof ApiClientError && error.code === 'CONFLICT';

/** This page, for the server to tell its own saves from another tab's (api.md #14 rule 3). */
export const PAGE_ID = crypto.randomUUID();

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
  /** The revision of the stored draft that this page's draft started from. */
  const rev = useRef<number | undefined>(undefined);
  /** The drafts sent without an answer since the last saved one: the server may have any of them. */
  const unanswered = useRef(new Set<string>());
  /**
   * The draft sent when the page closed: the browser's Back can bring the page to life again. Apart
   * from the others, because a save that ran meanwhile says nothing about this one when it ends.
   */
  const closingDraft = useRef<string | null>(null);
  const addClosingDraft = () => {
    if (closingDraft.current !== null) unanswered.current.add(closingDraft.current);
    closingDraft.current = null;
  };
  const [savedDraftJsonForFeedback, setSavedDraftJsonForFeedback] = useState<string | null>(null);
  /** A save was refused, and the page has taken the newer draft over since. */
  const [takenOver, setTakenOver] = useState(false);

  const save = useMutation({
    mutationKey: ['exam', examId],
    mutationFn: async (content: ExamContent) => {
      const lost = new Set(unanswered.current);
      const send = () => {
        unanswered.current.add(JSON.stringify(content));
        return api('exams.saveDraft', {
          params: { examId },
          query: { rev: rev.current, page: PAGE_ID },
          body: content,
        });
      };
      try {
        return await send();
      } catch (error) {
        if (!(error instanceof ApiClientError) || error.status >= 500) throw error;
        unanswered.current = lost; // this one was refused, so it isn't stored
        addClosingDraft();
        if (!isConflict(error) || lost.size === 0) throw error;
        // The newer draft may be this page's own: a save that arrived although its answer was lost.
        const stored = await api('exams.get', { params: { examId } });
        if (stored.role !== 'professor' || !lost.has(JSON.stringify(stored.draft))) throw error;
        rev.current = stored.draftRev;
        return send();
      }
    },
    // Here, not after mutateAsync, so the cache has the draft before the saves running drop.
    onSuccess: (saved, content) => {
      setTakenOver(false);
      rev.current = saved.rev;
      unanswered.current.clear();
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
        cached?.role === 'professor' ? { ...cached, draft: content, draftRev: saved.rev } : cached,
      );
    },
    // The exam closed while this page was open: reload it, so leaving no longer tries to save. The
    // server checks the draft before the state, so a draft it refuses may be the one of a closed exam.
    // After a conflict the reload brings the newer draft, for a page that changed nothing itself.
    onError: (error) => {
      if (
        isConflict(error) ||
        (error instanceof ApiClientError && (error.code === 'EXAM_CLOSED' || error.status === 400))
      )
        void client.invalidateQueries({ queryKey: ['exam', examId] });
    },
  });

  /** The last save got no answer, so the server may have another draft than the last saved one. */
  const unsure = save.isError && unanswered.current.size > 0;

  /**
   * Saves after every save before it; a draft that is already saved isn't sent again, unless
   * `always`: publishing must fail when the server has a newer draft than the page shows.
   */
  const persistDraft = useCallback(
    (content: ExamContent, always = false) => {
      const contentJson = JSON.stringify(content);
      const operation = saveQueue.current.then(async () => {
        const stored = savedDraftJson.current === contentJson && unanswered.current.size === 0;
        if (stored && !always) return;
        await save.mutateAsync(content);
        savedDraftJson.current = contentJson;
        setSavedDraftJsonForFeedback(contentJson);
      });
      saveQueue.current = operation.catch(() => undefined);
      return operation;
    },
    [save.mutateAsync],
  );

  /**
   * The draft the server has, when the page opens (or opens again after the saves of the last visit)
   * and when it takes a newer one over.
   */
  const initialize = ({ draft: content, draftRev }: ExamForProfessor) => {
    const contentJson = JSON.stringify(content);
    // This page's own save, whose answer was lost: what was changed back since stays on the page.
    addClosingDraft();
    const own = unanswered.current.has(contentJson);
    unanswered.current.clear();
    setTakenOver(!own && isConflict(save.error));
    save.reset(); // the refused save was of the draft replaced here
    initializedExamId.current = examId;
    rev.current = draftRev;
    savedDraftJson.current = contentJson;
    setSavedDraftJsonForFeedback(contentJson);
    if (!own) setDraft(content);
  };
  const initialized = initializedExamId.current === examId;
  /** The server has a newer draft, so no save of this one can succeed. */
  const conflict = isConflict(save.error);

  useEffect(() => {
    if (!draft || !autosave || conflict || initializedExamId.current !== examId) return;
    // The state, not the ref: a save that ends runs this again, for a change undone while it ran.
    // Only a change sends a draft whose answer was lost again, so that isn't a dependency.
    if (JSON.stringify(draft) === savedDraftJsonForFeedback && unanswered.current.size === 0)
      return;
    const timer = window.setTimeout(() => {
      void persistDraft(draft).catch(() => undefined);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [draft, examId, autosave, conflict, persistDraft, savedDraftJsonForFeedback]);

  // The state, not the ref, so a save that ends shows here (a change undone while it ran).
  const edited = draft !== null && JSON.stringify(draft) !== savedDraftJsonForFeedback;
  const draftChanged = edited || unsure;

  return {
    draft,
    setDraft,
    initialize,
    initialized,
    save,
    persistDraft,
    /** Nothing typed here would be lost when this is false, so the page can take a newer draft over. */
    edited,
    unsure,
    /** Edited, or the server may have another draft than the page shows: leaving saves it first. */
    draftChanged,
    /**
     * Not once the draft is changed back to what is saved: it isn't sent again, so this would stay.
     * Publishing sends also an unchanged draft, and then shows why that failed.
     */
    saveError: draftChanged || conflict || save.variables === draft ? save.error : null,
    conflict,
    takenOver: takenOver && !conflict, // a newer one again: this page no longer shows it
    rev,
    closingDraft,
  };
}
