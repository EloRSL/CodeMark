import { writeFileSync } from 'node:fs';
import { demoResetSql } from './demoReset';

// Writes seed/demo-reset.sql with R = now: the demo reset of issue #183 (docs/demo-data.md).
writeFileSync(
  new URL('./demo-reset.sql', import.meta.url),
  demoResetSql(Date.now()).join('\n') + '\n',
);
