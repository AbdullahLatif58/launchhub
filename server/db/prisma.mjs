let prismaPromise;

export function isPostgresConfigured(env=process.env) {
  return Boolean(env.RWLA_DATABASE_URL?.trim());
}

export async function getPrisma() {
  const connectionString=process.env.RWLA_DATABASE_URL?.trim();
  if(!connectionString)throw new Error('RWLA_DATABASE_URL is required for the PostgreSQL database.');
  if(!prismaPromise)prismaPromise=(async()=>{
    const [{PrismaClient},{PrismaPg}]=await Promise.all([
      import('@prisma/client'),
      import('@prisma/adapter-pg'),
    ]);
    const adapter=new PrismaPg({connectionString,max:Number.parseInt(process.env.RWLA_PG_POOL_MAX||'8',10)||8});
    const client=new PrismaClient({adapter,log:process.env.RWLA_DB_LOG==='1'?['error','warn']:['error']});
    await client.$connect();
    return client;
  })().catch(error=>{prismaPromise=undefined;throw error;});
  return prismaPromise;
}

export async function verifyPostgres() {
  const prisma=await getPrisma();
  await prisma.$queryRaw`SELECT 1`;
  return true;
}

export async function disconnectPrisma() {
  if(!prismaPromise)return;
  const prisma=await prismaPromise;
  await prisma.$disconnect();
  prismaPromise=undefined;
}
