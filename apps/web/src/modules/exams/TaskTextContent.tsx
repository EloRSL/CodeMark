import type { Task } from '@codemark/contracts';
import { useTranslation } from 'react-i18next';
import { CodeEditor } from '@/lib/editor/CodeEditor';
import { Instructions } from './Instructions';
import { MarkdownContent } from './MarkdownContent';

type TaskText = Pick<Task, 'instructions' | 'tips' | 'starterCode' | 'language'>;

export function TaskTextContent({ task }: { task: TaskText }) {
  const { t } = useTranslation();

  return (
    <div className="space-y-4">
      {task.instructions && <Instructions source={task.instructions} />}
      {task.tips && (
        <section>
          <h4 className="text-sm font-semibold">{t('exams.fields.tips')}</h4>
          <MarkdownContent source={task.tips} />
        </section>
      )}
      {task.starterCode && (
        <section>
          <h4 className="text-sm font-semibold">{t('exams.fields.starterCode')}</h4>
          <CodeEditor
            value={task.starterCode}
            readOnly
            fitContent
            autocomplete={false}
            language={task.language}
            label={t('exams.fields.starterCode')}
          />
        </section>
      )}
    </div>
  );
}
