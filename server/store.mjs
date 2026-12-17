import { mkdir, readFile, open, rename, chmod, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import {getPrisma,isPostgresConfigured} from './db/prisma.mjs';
import {migrateRecordingsToPrisma} from './recordings/prisma-recordings.mjs';

/** A single-process, atomic, durable local store. The server owns all data. */
export class Store {
  constructor(directory) {
    this.directory = resolve(directory);
    this.path = join(this.directory, 'store.json');
    this.queue = Promise.resolve();
    this.prisma = null;
  }
  async init() {
    await mkdir(join(this.directory, 'assets'), { recursive: true, mode: 0o700 });
    let created = false;
    try {
      this.data = JSON.parse(await readFile(this.path, 'utf8'));
      if (this.data.schemaVersion !== 1 || !this.data.recipes || !this.data.runs || !this.data.sources) {
        throw new Error('Unsupported data store. Keep this folder and restore a compatible backup.');
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      created = true;
      this.data = {
        schemaVersion: 1, createdAt: new Date().toISOString(),
        bridgeToken: randomBytes(32).toString('hex'),
        sources: {}, recipes: {}, runs: {}, assets: {}, seeded: false,
      };
    }
    if(isPostgresConfigured()) {
      this.prisma=await getPrisma();
      try {
        const saved=await this.prisma.recorderSnapshot.findUnique({where:{id:'launchhub'}});
        if(saved) {
          const data=saved.payload;
          if(!data||data.schemaVersion!==1||!data.recipes||!data.runs||!data.sources)throw new Error('The RWLA recorder snapshot has an unsupported structure. Restore the pre-migration checkpoint before retrying.');
          this.data=data;
        } else {
          // First PostgreSQL start imports the existing v1 store byte-for-byte at the data-model level.
          await this.prisma.recorderSnapshot.create({data:{id:'launchhub',payload:JSON.parse(JSON.stringify(this.data))}});
        }
      } catch(error) {
        if(error?.code==='P2021'||error?.code==='P2022')throw new Error('RWLA PostgreSQL tables are missing. Run npm run db:migrate before starting LaunchHub.');
        throw error;
      }
    }
    // Opening an existing store is read-only. Startup must never rewrite runs,
    // recording definitions, saved values, or audit history.
    if (created) await this.persist();
    return this;
  }
  async persist() {
    if(this.prisma) {
      await this.prisma.recorderSnapshot.upsert({where:{id:'launchhub'},create:{id:'launchhub',payload:JSON.parse(JSON.stringify(this.data))},update:{payload:JSON.parse(JSON.stringify(this.data))}});
      if(this.prisma.recording)await migrateRecordingsToPrisma(this.prisma,this.data);
      return;
    }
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
