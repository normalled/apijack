import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { mkdirSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

/**
 * Output larger than a pipe buffer must reach a pipe reader whole (#204).
 * Runs the real bin/apijack.ts, because the fault was in what `run()` touched
 * before the command printed: on Bun, reading `process.stdout` (or
 * `process.stderr`) puts its fd in non-blocking mode, and a later `console.log`
 * drops whatever the pipe cannot take in one write.
 */

const binPath = join(import.meta.dir, '..', 'bin', 'apijack.ts');
const projectRoot = join(tmpdir(), `apijack-bin-pipe-${Date.now()}-${process.pid}`);
const fakeHome = join(projectRoot, '.home');

// Comfortably past the 64 KB pipe buffer.
const BIG = 100_000;

beforeAll(() => {
    mkdirSync(join(projectRoot, '.apijack', 'commands'), { recursive: true });
    mkdirSync(fakeHome, { recursive: true });
    // A named project registers the built-in `skills` command, which is what
    // makes `run()` build the skills notice before every command.
    writeFileSync(join(projectRoot, '.apijack.json'), JSON.stringify({ name: 'pipe-int-cli' }));
    writeFileSync(
        join(projectRoot, '.apijack', 'commands', 'big-output.ts'),
        `export default (program) => {
    program.command('big-output').action(() => {
        console.log('x'.repeat(${BIG}));
    });
};
`,
    );
});

afterAll(() => {
    rmSync(projectRoot, { recursive: true, force: true });
});

// The pipeline needs a POSIX shell.
describe.skipIf(process.platform === 'win32')('bin/apijack.ts output through a pipe', () => {
    test('output larger than the pipe buffer arrives whole, even to a reader that starts late', async () => {
        // The reader sleeps first, so the pipe is still full when the CLI has printed everything.
        const proc = Bun.spawn(
            ['sh', '-c', '"$0" "$1" big-output | (sleep 0.3; wc -c)', process.execPath, binPath],
            {
                cwd: projectRoot,
                stdout: 'pipe',
                // A CLI that fails to start shows up as a wrong byte count; let it say why.
                stderr: 'inherit',
                env: {
                    ...process.env,
                    // os.homedir() reads USERPROFILE on Windows, HOME elsewhere.
                    HOME: fakeHome,
                    USERPROFILE: fakeHome,
                    APIJACK_SKIP_UPDATE: '1',
                    APIJACK_URL: 'http://localhost:9999',
                    APIJACK_USER: 'fixture-user',
                    APIJACK_PASS: 'fixture-pass',
                },
            },
        );
        const received = Number((await new Response(proc.stdout).text()).trim());

        await proc.exited;

        expect(received).toBe(BIG + 1); // the text plus console.log's newline
    });
});
