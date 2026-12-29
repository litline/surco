import { spawn } from 'node:child_process';

/** Of what a program says when it fails, the end */
const TAIL = 4000;

export type Run = (program: string, args: string[], signal?: AbortSignal) => Promise<string>;

/** Without a shell: nothing of what is written in a title or a link can be an order. Returns what it writes */
export const run: Run = (program, args, signal) =>
    new Promise((resolve, reject) => {
        const child = spawn(program, args, { stdio: ['ignore', 'pipe', 'pipe'], signal });
        const written: Buffer[] = [];
        let said = '';

        child.stdout.on('data', (data: Buffer) => written.push(data));
        child.stderr.on('data', (data: Buffer) => (said = (said + data.toString()).slice(-TAIL)));
        child.once('error', reject);
        child.once('close', (code) =>
            code === 0
                ? resolve(Buffer.concat(written).toString())
                : reject(new Error(said.trim() || `${program} ended with ${code}`)),
        );
    });
