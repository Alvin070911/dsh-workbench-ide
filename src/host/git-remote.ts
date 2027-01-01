import type { Context } from '@deepseek-ai/cordis';
import type { Session } from '@deepseek-ai/dsh-session';
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
import type { WorkspaceGitSnapshot } from './types.js';

interface SubprocessLike {
  resolveExecutable(command: string, env?: Record<string, string>, signal?: AbortSignal): Promise<string>;
  spawn(spec: Record<string, unknown>): {
    done: Promise<{ exitCode: number | null }>;
    collected: {
      stdout?: { readFrom(offset: number): { text: string; lossy: boolean } };
      stderr?: { readFrom(offset: number): { text: string } };
    };
  };
}

/** Bounded read-only Git inspection. No index, worktree, refs or config writes are performed. */
export class WorkspaceGitService extends TypertRemoteService {
  static inject = ['typert', 'subprocess', 'sandboxPolicy'];

  constructor(ctx: Context) {
    super(ctx, 'workspaceGit');
  }

  @Remote('inspect')
  async inspect(session: Session, signal?: AbortSignal): Promise<WorkspaceGitSnapshot> {
    signal?.throwIfAborted();
    const ctx = this.ctx as Context & { subprocess: SubprocessLike };
    const policy = ctx.sandboxPolicy.resolve({ session });
    const cwd = policy?.workspaceRoot;
    if (typeof cwd !== 'string' || !cwd) throw new Error('The active Session has no sandbox workspace root.');
    const subprocess = ctx.subprocess;
    const executable = await subprocess.resolveExecutable('git', undefined, signal);
    signal?.throwIfAborted();
    const run = async (args: string[], maxBytes = 256 * 1024) => {
      const timeout = AbortSignal.timeout(4000);
      const commandSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
      const handle = subprocess.spawn({
        argv: [executable, '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', ...args],
        cwd,
        stdio: { stdin: 'ignore', stdout: { maxBytes }, stderr: { maxBytes: 16 * 1024 } },
        graceMs: 1000,
        signal: commandSignal,
        env: { GIT_CONFIG: undefined, GIT_CONFIG_COUNT: '0', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' },
      });
      const outcome = await handle.done;
      if (commandSignal.aborted) throw commandSignal.reason ?? new Error('Git inspection was cancelled or timed out.');
      const stdout = handle.collected.stdout?.readFrom(0) ?? { text: '', lossy: false };
      const stderr = handle.collected.stderr?.readFrom(0).text ?? '';
      return { exitCode: outcome.exitCode, stdout: stdout.text, stderr, truncated: stdout.lossy };
    };
    const status = await run(['status', '--porcelain=v1', '--branch', '-uall']);
    signal?.throwIfAborted();
    if (status.exitCode !== 0) {
      if (/not a git repository/i.test(status.stderr)) {
        return { available: true, isRepository: false, branch: '', status: '', diff: '', stagedDiff: '', truncated: false };
      }
      throw new Error('git status failed: ' + status.stderr.trim());
    }
    const [branch, diff, stagedDiff] = await Promise.all([
      run(['branch', '--show-current'], 16 * 1024),
      run(['diff', '--no-ext-diff', '--no-color', '--unified=3'], 512 * 1024),
      run(['diff', '--cached', '--no-ext-diff', '--no-color', '--unified=3'], 512 * 1024),
    ]);
    signal?.throwIfAborted();
    for (const [name, result] of [['branch', branch], ['diff', diff], ['staged diff', stagedDiff]] as const) {
      if (result.exitCode !== 0) throw new Error('git ' + name + ' failed: ' + result.stderr.trim());
    }
    return {
      available: true, isRepository: true, branch: branch.stdout.trim(),
      status: status.stdout, diff: diff.stdout, stagedDiff: stagedDiff.stdout,
      truncated: status.truncated || branch.truncated || diff.truncated || stagedDiff.truncated,
    };
  }
}
