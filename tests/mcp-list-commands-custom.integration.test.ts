import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { listCommandsTool } from '../src/mcp/tools/commands/list-commands/list-commands';

/**
 * list_commands must include a project's hand-written commands (#205). It reads
 * them off the real CLI's --help, so this runs against bin/apijack.ts with a
 * fixture project: a change to the help layout that hides them fails here.
 */

const repoRoot = join(import.meta.dir, '..');
const binPath = join(repoRoot, 'bin', 'apijack.ts');
const projectRoot = join(tmpdir(), `apijack-mcp-list-custom-${Date.now()}-${process.pid}`);
const fakeHome = join(projectRoot, '.home');
const generatedDir = join(projectRoot, '.apijack', 'generated');

// The CLI that list_commands spawns inherits this process's environment; point its
// home at the fixture (os.homedir() reads USERPROFILE on Windows, HOME elsewhere).
const savedEnv = {
    HOME: process.env.HOME,
    USERPROFILE: process.env.USERPROFILE,
    APIJACK_SKIP_UPDATE: process.env.APIJACK_SKIP_UPDATE,
};

beforeAll(() => {
    mkdirSync(join(projectRoot, '.apijack', 'commands'), { recursive: true });
    mkdirSync(fakeHome, { recursive: true });
    writeFileSync(join(projectRoot, '.apijack.json'), JSON.stringify({ name: 'list-int-cli' }));
    writeFileSync(
        join(projectRoot, '.apijack', 'commands', 'import-pets.ts'),
        `export default (program) => {
    program.command('import-pets <file>').description('Import pets from a CSV file').action(() => {});
};
`,
    );
    // A description that runs over several lines, with a blank one in the middle.
    writeFileSync(
        join(projectRoot, '.apijack', 'commands', 'notes.ts'),
        `export default (program) => {
    program.command('notes').description('Export notes\\nto a file of your choice\\n\\nExamples:\\n  notes --all').action(() => {});
};
`,
    );
    writeFileSync(
        join(projectRoot, '.apijack', 'commands', 'ping.ts'),
        `export default (program) => {
    program.command('ping').action(() => {});
};
`,
    );
    // The generated half of the listing, from the list-commands fixture map.
    cpSync(join(repoRoot, 'src', 'mcp', 'tools', 'commands', 'list-commands', 'fixtures'), generatedDir, { recursive: true });

    process.env.HOME = fakeHome;
    process.env.USERPROFILE = fakeHome;
    process.env.APIJACK_SKIP_UPDATE = '1';
});

afterAll(() => {
    for (const [key, value] of Object.entries(savedEnv)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }

    rmSync(projectRoot, { recursive: true, force: true });
});

async function list(filter?: string, cliInvocation: string[] = [process.execPath, binPath]): Promise<string> {
    const result = await listCommandsTool.handler({ filter }, {
        cliName: 'apijack',
        cliInvocation,
        generatedDir,
        routinesDir: join(projectRoot, '.apijack', 'routines'),
        projectRoot,
    });

    return result.content[0].text;
}

describe('MCP list_commands in a project with custom commands', () => {
    test('a custom command is listed with its description and marked custom', async () => {
        expect(await list('import')).toBe('import-pets  - Import pets from a CSV file  [custom]');
    });

    test('a custom command without a description is listed by name', async () => {
        expect(await list('ping')).toBe('ping  [custom]');
    });

    test('a multi-line description is listed by its first line, and hides no other command', async () => {
        const lines = (await list()).split('\n');

        expect(lines.filter(l => l.endsWith('[custom]')).sort()).toEqual([
            'import-pets  - Import pets from a CSV file  [custom]',
            'notes  - Export notes  [custom]',
            'ping  [custom]',
        ]);
    });

    test('custom commands follow the generated ones in the full listing', async () => {
        const lines = (await list()).split('\n');

        expect(lines).toContain('admin list  - List admins');
        expect(lines.indexOf('admin list  - List admins')).toBeLessThan(lines.indexOf('ping  [custom]'));
    });

    test('a filter that matches neither kind reports no commands', async () => {
        expect(await list('nonexistent')).toBe('No commands found matching "nonexistent".');
    });

    test('generated commands are still listed when the CLI cannot be run', async () => {
        const text = await list('admin', ['/nonexistent/apijack-cli']);

        expect(text).toContain('admin list');
        expect(text).not.toContain('[custom]');
    });
});
