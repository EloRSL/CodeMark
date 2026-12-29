import { LIMITS, type Runner } from '@codemark/contracts';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SavedAlert } from '../../components/ui/alert';
import { errorKey } from '../../lib/api';
import { useRunner } from '../../lib/runner/useRunner';
import { runHiddenTestCheck } from './runHiddenTestCheck';

export function HiddenTestCheck({ examId, onDone }: { examId: string; onDone?: () => void }) {
  const { t } = useTranslation();
  const runner = useRunner();

  const [progress, setProgress] = useState({
    done: 0,
    total: 0,
  });

  const [slow, setSlow] = useState(false);
  const [sandbox, setSandbox] = useState(false);
  const [finished, setFinished] = useState(false);
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState<ReturnType<typeof errorKey> | null>(null);

  const onDoneRef = useRef(onDone);

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    let timer: ReturnType<typeof setTimeout> | undefined;

    const trackedRunner: Runner = {
      async run(code, inputs, timeLimitMs, language) {
        timer = setTimeout(() => {
          if (!signal.aborted) {
            setSlow(true);
          }
        }, LIMITS.runnerReadyMs);

        try {
          return await runner.run(code, inputs, timeLimitMs, language);
        } finally {
          clearTimeout(timer);

          if (!signal.aborted) {
            setSlow(false);
          }
        }
      },
    };

    async function start() {
      await Promise.resolve();

      if (signal.aborted) {
        return;
      }

      setProgress({ done: 0, total: 0 });
      setSlow(false);
      setSandbox(false);
      setFinished(false);
      setClosed(false);
      setError(null);

      try {
        await runHiddenTestCheck(examId, trackedRunner, signal, (done, total, sandbox) => {
          if (!signal.aborted) {
            setProgress({ done, total });
            setSandbox(sandbox);
          }
        });

        if (!signal.aborted) {
          setFinished(true);
          onDoneRef.current?.();
        }
      } catch (error: unknown) {
        if (!signal.aborted) {
          console.error(error);
          setSandbox(false);
          setError(errorKey(error));
        }
      }
    }

    void start();

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [examId, runner]);

  // done and nothing to report: a message that closes itself, like "saved"
  if (finished && !error) {
    return closed ? null : (
      <SavedAlert onClose={() => setClosed(true)}>{t('submissions.checkDone')}</SavedAlert>
    );
  }

  return (
    <section className="space-y-1 rounded-xl border bg-card p-4 text-sm">
      <h2 className="font-semibold">{t('submissions.hiddenTestCheck')}</h2>

      <div role="status">
        {progress.total > 0 && !sandbox && <p>{t('submissions.checkProgress', progress)}</p>}
        {sandbox && <p>{t('submissions.checkSandbox')}</p>}
        {slow && <p>{t('submissions.checkSlow')}</p>}
      </div>

      {error && (
        <div role="alert" className="text-destructive">
          <p>{t(error)}</p>
          <p>{t('submissions.checkFailed')}</p>
        </div>
      )}
    </section>
  );
}
