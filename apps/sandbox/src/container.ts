import { LIMITS } from '@codemark/contracts';
import { PYTHON_BOOTSTRAP } from './bootstrap';

export function containerArgs(name: string, image: string, code = 'pass'): string[] {
  const encoded = Buffer.from(code, 'utf8').toString('base64');
  const chunks = encoded.match(/.{1,65536}/g) ?? [];

  return [
    'create',
    '--name',
    name,
    '--label=codemark.sandbox=true',
    '--pull=never',
    '--timeout',
    String(Math.ceil((LIMITS.runnerReadyMs + LIMITS.timeLimitMs.max) / 1000)),
    '--interactive',
    '--network=none',
    '--ipc=none',
    '--image-volume=ignore',
    '--read-only',
    '--read-only-tmpfs=false',
    '--tmpfs',
    `/tmp:rw,noexec,nosuid,nodev,size=${LIMITS.sandboxTmpBytes}`,
    '--user=65534:65534',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges',
    '--memory',
    String(LIMITS.sandboxMemoryBytes),
    '--memory-swap',
    String(LIMITS.sandboxMemoryBytes),
    '--cpus',
    String(LIMITS.sandboxCpus),
    '--pids-limit',
    String(LIMITS.sandboxPids),
    '--http-proxy=false',
    '--log-driver=none',
    '--workdir=/tmp',
    image,
    'python',
    '-I',
    '-B',
    '-u',
    '-c',
    PYTHON_BOOTSTRAP,
    ...chunks,
  ];
}
