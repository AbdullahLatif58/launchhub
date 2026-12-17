import {loadEnvConfig} from '@next/env';
import {defineConfig} from 'prisma/config';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const serverRoot=dirname(fileURLToPath(import.meta.url));
loadEnvConfig(serverRoot);

const url=process.env.RWLA_DATABASE_URL;

export default defineConfig({
  schema:join(serverRoot,'prisma/schema.prisma'),
  migrations:{path:join(serverRoot,'prisma/migrations')},
  ...(url?{datasource:{url}}:{}),
});
