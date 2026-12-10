import { z } from 'zod';
import { resolve } from 'path';
import { defineTool, type McpContext } from '../../../types';
import { textResult } from '../../../utils/text-result';
import { getGeneratedDir } from '../../../utils/get-generated-dir';
import { runCli } from '../../../utils/run-cli';

/** The heading showCustomHelp (cli-builder.ts) puts above a project's hand-written commands. */
const CUSTOM_COMMANDS_HEADING = 'Custom Commands:';

/**
 * Hand-written commands are not in the command map, so read them off the CLI's
 * own --help. A CLI that cannot be run just lists none.
 */
async function customCommandLines(ctx: McpContext): Promise<string[]> {
    try {
        const { stdout, exitCode } = await runCli(ctx.cliInvocation, ['--help'], ctx.projectRoot ?? undefined);

        if (exitCode !== 0) return [];

        const section = stdout.split(`\n${CUSTOM_COMMANDS_HEADING}\n`)[1]?.split('\n\n')[0] ?? '';

        return section.split('\n').filter(Boolean).map((line) => {
            const [name, ...description] = line.trim().split(/\s+/);

            return [name, ...(description.length > 0 ? [`- ${description.join(' ')}`] : []), '[custom]'].join('  ');
        });
    } catch {
        return [];
    }
}

export const listCommandsTool = defineTool({
    name: 'list_commands',
    description: 'List available CLI commands. Optionally filter by a prefix to narrow results. Commands marked [custom] are hand-written: run "<command> --help" through run_commands for their arguments.',
    schema: {
        filter: z.string().optional().describe('Optional prefix to filter commands, e.g. "admin" or "todos"'),
    },
    handler: async (params, ctx) => {
        try {
            const mapPath = resolve(getGeneratedDir(ctx), 'command-map');
            const mapModule = await import(mapPath);
            const commandMap: Record<
                string,
                {
                    operationId: string;
                    pathParams: string[];
                    queryParams: string[];
                    hasBody: boolean;
                    description?: string;
                }
            > = mapModule.commandMap;

            let entries = Object.entries(commandMap);
            let customLines = await customCommandLines(ctx);

            if (params.filter) {
                const prefix = params.filter.toLowerCase();
                entries = entries.filter(([path]) =>
                    path.toLowerCase().startsWith(prefix),
                );
                customLines = customLines.filter(line => line.toLowerCase().startsWith(prefix));
            }

            if (entries.length === 0 && customLines.length === 0) {
                return textResult(
                    params.filter
                        ? `No commands found matching "${params.filter}".`
                        : 'No commands available. Run generate first.',
                );
            }

            const lines = entries.map(([path, info]) => {
                const parts = [path];

                if (info.description) parts.push(`- ${info.description}`);

                if (info.pathParams.length > 0)
                    parts.push(`[path: ${info.pathParams.join(', ')}]`);

                if (info.queryParams.length > 0)
                    parts.push(`[query: ${info.queryParams.join(', ')}]`);

                if (info.hasBody) parts.push('[has body]');

                return parts.join('  ');
            });

            return textResult([...lines, ...customLines].join('\n'));
        } catch {
            return textResult(
                'Command map not available. Run generate first.\n'
                + `Looked in: ${getGeneratedDir(ctx)}/command-map.ts`,
                true,
            );
        }
    },
});
