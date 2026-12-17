import { mkdir, readFile, open, rename, chmod, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';

/** A single-process, atomic, durable local store. The server owns all data. */
export class Store {
  constructor(directory) {
    this.directory = resolve(directory);
    this.path = join(this.directory, 'store.json');
    this.queue = Promise.resolve();
  }
  async init() {
    await mkdir(join(this.directory, 'assets'), { recursive: true, mode: 0o700 });
    try {
      this.data = JSON.parse(await readFile(this.path, 'utf8'));
      if (this.data.schemaVersion !== 1 || !this.data.recipes || !this.data.runs || !this.data.sources) {
        throw new Error('Unsupported data store. Keep this folder and restore a compatible backup.');
      }
      // A server restart does not prove that a dispatched browser action failed.
      for (const run of Object.values(this.data.runs)) {
        if (run.status === 'running') {
          run.status = 'paused';
          run.control = 'pause';
          run.pauseReason = 'restart';
          run.lastError = run.activeStep
            ? 'Server restarted during a step. Check the browser result before retrying or marking it handled.'
            : 'Server restarted. Resume from the next saved step.';
        }
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      this.data = {
        schemaVersion: 1, createdAt: new Date().toISOString(),
        bridgeToken: randomBytes(32).toString('hex'),
        sources: {}, recipes: {}, runs: {}, assets: {}, seeded: false,
      };
    }
    await this.persist();
    return this;
  }
  async persist() {
    const temporary = `${this.path}.next`;
    const handle = await open(temporary, 'w', 0o600);
    try { await handle.writeFile(JSON.stringify(this.data, null, 2)); await handle.sync(); }
    finally { await handle.close(); }
    await rename(temporary, this.path);
    await chmod(this.path, 0o600);
  }
  mutate(action) {
    const operation = this.queue.then(async () => {
      // Rollback in-memory state if validation or a disk write fails.
      const previous = structuredClone(this.data);
      try {
        const result = await action(this.data);
        await this.persist();
        return structuredClone(result);
      } catch (error) { this.data = previous; throw error; }
    });
    this.queue = operation.catch(() => {});
    return operation;
  }
  async settled() { await this.queue; }
  async exists() { try { return (await stat(this.path)).isFile(); } catch { return false; } }
}
