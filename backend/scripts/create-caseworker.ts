// Creates a caseworker; password from stdin without echo (SPEC §12.4)
import { hash } from 'argon2';
import { randomBytes } from 'node:crypto';
import { config } from '../src/config.ts';
import { openDb } from '../src/db/index.ts';

function readPassword(prompt: string): Promise<string> {
  const stdin = process.stdin;
  process.stdout.write(prompt);
  stdin.setRawMode?.(true);
  stdin.setEncoding('utf8');
  return new Promise((resolve) => {
    let value = '';
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\u0003') process.exit(130);
        if (ch === '\r' || ch === '\n') {
          stdin.off('data', onData).pause();
          stdin.setRawMode?.(false);
          process.stdout.write('\n');
          return resolve(value);
        }
        value = ch === '\u007f' || ch === '\b' ? value.slice(0, -1) : value + ch;
      }
    };
    stdin.on('data', onData).resume();
  });
}

const username = process.argv[2];
if (!username) throw new Error('usage: npm run create-caseworker -w backend -- <username>');
const password = await readPassword('Password (min. 12 characters): ');
if (password.length < 12) throw new Error('password is shorter than 12 characters');
// Piped input has one line, so only a terminal is asked twice
if (process.stdin.isTTY && (await readPassword('Repeat: ')) !== password) {
  throw new Error('passwords differ');
}

openDb(config.DB_PATH)
  .prepare('INSERT INTO caseworkers (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)')
  .run(randomBytes(16).toString('hex'), username, await hash(password), new Date().toISOString()); // argon2id is the default
console.log(`created ${username}`);
