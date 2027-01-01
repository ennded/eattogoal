/** A line of a stack trace: "at name (file:line:column)", "at file:line:column" or "at name (<anonymous>)". */
const FRAME = /^\s+at .*(:\d+:\d+\)?|\((native|<anonymous>)\))$/;

export interface SafeError {
  name: string;
  code?: string | number;
  /** Only the "at ..." lines. */
  stack?: string;
}

/**
 * What may be logged about an error. Never its message, cause, nested errors or other fields: errors of the database,
 * validation and JSON repeat what the user sent, such as a phone number, a weight or an allergy.
 */
export function safeError(err: unknown): SafeError {
  if (typeof err !== 'object' || err === null) return { name: 'NotAnError' };
  const { name, code, message, stack } = err as Record<string, unknown>;
  const safe: SafeError = { name: typeof name === 'string' && /^[A-Za-z]\w{0,59}$/.test(name) ? name : 'Error' };
  if (typeof code === 'string' ? /^[A-Za-z]\w{0,59}$/.test(code) : Number.isInteger(code) && Math.abs(code as number) < 1_000_000) {
    safe.code = code as string | number;
  }
  if (typeof stack === 'string') {
    // The stack begins with the message, and a line of the message can look like a stack line. So the message goes first.
    const at = typeof message === 'string' && message ? stack.indexOf(message) : -1;
    const frames = (at < 0 ? stack : stack.slice(at + (message as string).length)).split('\n').filter((line) => FRAME.test(line));
    if (frames.length > 0) safe.stack = frames.join('\n');
  }
  return safe;
}
