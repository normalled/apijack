import { inspect } from 'util';

/** A CLI's own advice for an error it recognizes (see `CliOptions.errorHint`). */
export type ErrorHint = (error: unknown) => string | undefined;

function parseBody(body: unknown): unknown {
    if (typeof body !== 'string') return body;

    try {
        return JSON.parse(body);
    } catch {
        return body;
    }
}

/** A thrown value that isn't an Error, as text: JSON when it has any, else what the runtime would print. */
function describe(value: unknown): string {
    if (typeof value !== 'object' || value === null) return String(value);

    try {
        return JSON.stringify(value) ?? inspect(value);
    } catch {
        return inspect(value);
    }
}

/** A hint is advice, never a second failure: one that throws or isn't a string is dropped. */
function hintFor(error: unknown, errorHint?: ErrorHint): string | undefined {
    try {
        const hint = errorHint?.(error);

        return typeof hint === 'string' && hint !== '' ? hint : undefined;
    } catch {
        return undefined;
    }
}

/**
 * What the CLI prints on stderr when a command fails. A failed API response (the
 * generated client throws `{ status, body }`) becomes one JSON object with the body
 * parsed, so a script or agent can read it; anything else is `error: <message>`.
 * Never throws: whatever was thrown, something readable comes back.
 */
export function formatCliError(error: unknown, errorHint?: ErrorHint): string {
    const hint = hintFor(error, errorHint);
    const fields = (typeof error === 'object' && error !== null ? error : {}) as Record<string, unknown>;

    if (typeof fields.status === 'number' && 'body' in fields) {
        // The client's refresh-failure error carries the reason the refresh failed.
        const cause = fields.cause instanceof Error ? fields.cause.message : undefined;
        const report = (body: unknown) =>
            JSON.stringify({ status: fields.status, body, ...(cause ? { cause } : {}), ...(hint ? { hint } : {}) }, null, 2);

        try {
            return report(parseBody(fields.body));
        } catch {
            // Not serializable (circular, BigInt): show it the way the runtime would.
            return report(inspect(fields.body));
        }
    }

    let message: string;

    if (error instanceof Error) message = error.message || error.name;
    else if (typeof fields.message === 'string' && fields.message !== '') message = fields.message;
    else message = describe(error);

    // Bun's fetch reports the URL it could not reach as `path`, which its message leaves out.
    const where = typeof fields.path === 'string' && !message.includes(fields.path) ? ` (${fields.path})` : '';

    return `error: ${message}${where}${hint ? `\nhint: ${hint}` : ''}`;
}
