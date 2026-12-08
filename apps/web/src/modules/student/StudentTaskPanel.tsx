import type { StudentTask } from '@codemark/contracts';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { CodeEditor } from '@/lib/editor/CodeEditor';
import { MarkdownContent } from '@/modules/exams/MarkdownContent';
import { PublicTests } from './PublicTests';

export function StudentTaskPanel({
  task,
  autocomplete,
}: {
  task: StudentTask;
  autocomplete: boolean;
}) {
  const { t } = useTranslation();
  const [code, setCode] = useState(task.starterCode);

  return (
    <article className="space-y-4 rounded-lg border p-4">
      <h2 className="text-xl font-semibold">{task.title}</h2>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="min-w-0 space-y-4">
          <section className="space-y-2">
            <h3 className="font-semibold">{t('student.instructions')}</h3>
            <MarkdownContent source={task.instructions} />
          </section>

          {task.tips && (
            <section className="space-y-2">
              <h3 className="font-semibold">{t('student.tips')}</h3>
              <MarkdownContent source={task.tips} />
            </section>
          )}

          <section className="space-y-2">
            <h3 className="font-semibold">{t('student.rubric')}</h3>

            <ul className="space-y-2">
              {task.criteria.map((criterion) => (
                <li key={criterion.id} className="space-y-1 rounded border p-3">
                  <div className="flex justify-between gap-3">
                    <span className="font-medium">{criterion.name}</span>
                    <span className="shrink-0">
                      {t('student.points')}: {criterion.maxPoints}
                    </span>
                  </div>

                  <MarkdownContent source={criterion.description} />
                </li>
              ))}
            </ul>
          </section>
        </div>

        <section className="min-w-0 space-y-3">
          <h3 className="font-semibold">{t('student.code')}</h3>

          <p className="text-sm text-muted-foreground">{t('student.nameWarning')}</p>

          <CodeEditor value={code} onChange={setCode} autocomplete={autocomplete} />
          <PublicTests task={task} code={code} />
          {/* shortcut: disabled until the submit flow (task 10, M3) */}
          <Button disabled>{t('student.submit')}</Button>

          <p className="text-sm text-muted-foreground">{t('student.submitUnavailable')}</p>
        </section>
      </div>
    </article>
  );
}
