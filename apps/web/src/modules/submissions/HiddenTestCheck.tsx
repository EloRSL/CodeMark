import { LIMITS, type Runner } from '@codemark/contracts';
import { CheckIcon } from '@phosphor-icons/react/dist/csr/Check';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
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
      async run(code, inputs, timeLimitMs) {
        timer = setTimeout(() => {
          if (!signal.aborted) {
            setSlow(true);
          }
        }, LIMITS.runnerReadyMs);

        try {
          return await runner.run(code, inputs, timeLimitMs);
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

  // done and nothing to report: one line instead of a card
  const quiet = finished && !error;

  return (
    <section
      className={
        quiet
          ? 'flex items-center gap-1.5 text-[13px] text-muted-foreground'
          : 'grow basis-80 space-y-1 rounded-xl border bg-card p-4 text-sm'
      }
    >
      <h2 className={quiet ? 'sr-only' : 'font-semibold'}>{t('submissions.hiddenTestCheck')}</h2>
      {quiet && <CheckIcon aria-hidden="true" />}

      <div role="status" className={quiet ? 'flex flex-wrap gap-x-2' : undefined}>
        {progress.total > 0 && !sandbox && <p>{t('submissions.checkProgress', progress)}</p>}
        {sandbox && <p>{t('submissions.checkSandbox')}</p>}
        {slow && <p>{t('submissions.checkSlow')}</p>}

        {finished && <p>{t('submissions.checkDone')}</p>}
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
