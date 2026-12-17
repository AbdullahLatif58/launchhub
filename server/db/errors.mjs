export function publicDatabaseError(error) {
  if(error?.code==='P2002')return Object.assign(new Error('That record already exists.'),{status:409});
  if(error?.code==='P2003'||error?.code==='P2025')return Object.assign(new Error('The related record is missing or no longer available.'),{status:404});
  if(error?.code==='P2034')return Object.assign(new Error('Another workspace update is in progress. Retry this action.'),{status:409});
  if(error?.code==='P1001'||error?.code==='P1002'||error?.code==='P1017')return Object.assign(new Error('PostgreSQL is unavailable. Check the RWLA database connection.'),{status:503});
  return error;
}
