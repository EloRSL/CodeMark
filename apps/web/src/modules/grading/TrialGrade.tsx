import type { Task } from '@codemark/contracts';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { api, errorKey } from '@/lib/api';
import { CodeEditor } from '@/lib/editor/CodeEditor';

/** The AI grades sample code by the task's rubric before publishing; nothing is stored (S10). */
export function TrialGrade({ examId, task }: { examId: string; task: Task }) {
  const { t } = useTranslation();
  const [code, setCode] = useState(task.starterCode);
  const trial = useMutation({
    mutationFn: () => api('grading.trial', { params: { examId, taskId: task.id }, body: { code } }),
  });

  // The AI graded the saved rubric, one suggestion for each "ai" criterion. Another tab, or a save
  // that failed, can leave it different from the shown one, and then the lines would be wrong.
  const aiCriteria = task.criteria.filter((c) => c.kind === 'ai');
  const stale =
    trial.data !== undefined &&
    (trial.data.suggestions.length !== aiCriteria.length ||
      trial.data.suggestions.some((s) => !aiCriteria.some((c) => c.id === s.criterionId)));

  return (
    <div className="flex flex-col items-start gap-3 border-t pt-3">
      <p className="text-[13px] text-muted-foreground">{t('trial.hint')}</p>
      <div className="w-full [&_.cm-content]:min-h-24! [&_.cm-editor]:rounded-lg! [&_.cm-editor]:bg-card">
        <CodeEditor
          value={code}
          onChange={(next) => {
            setCode(next);
            trial.reset(); // the shown points were for the old code
          }}
          fitContent
          language={task.language}
          autocomplete={false}
          readOnly={trial.isPending} // the answer on its way is for this code
          label={t('trial.code', { title: task.title })}
        />
      </div>
      <Button
        type="button"
        variant="outline"
        disabled={trial.isPending || code.trim() === ''}
        onClick={() => trial.mutate()}
      >
        <PlusIcon aria-hidden="true" />
        {t('trial.run')}
      </Button>
      {trial.isPending && (
        <p role="status" className="text-[13px] text-muted-foreground">
          {t('common.loading')}
        </p>
      )}
      {trial.isError && <Alert>{t(errorKey(trial.error))}</Alert>}
      {trial.data && !trial.isPending && stale && <Alert>{t('errors.CONFLICT')}</Alert>}
      {trial.data && !trial.isPending && !stale && (
        <Alert variant="success">
          <div className="flex flex-col gap-1">
            <p>{t('trial.suggestion')}</p>
            {trial.data.suggestions.map((suggestion) => {
              const criterion = task.criteria.find((c) => c.id === suggestion.criterionId)!;
              return (
                <p key={suggestion.criterionId} className="font-normal">
                  {t('trial.line', {
                    name: criterion.name,
                    points: suggestion.points,
                    max: criterion.maxPoints,
                  })}{' '}
                  {suggestion.reason}
                </p>
              );
            })}
          </div>
        </Alert>
      )}
    </div>
  );
}
