import { getApi, dispatchRequest } from '../../../server/next-adapter.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
async function route(request:Request){try{return await dispatchRequest(request,await getApi());}catch(error){console.error('[LaunchHub API]',error instanceof Error?error.message:'Unknown server error');return Response.json({error:'Server unavailable. Check the terminal.'},{status:500,headers:{'Cache-Control':'no-store'}});}}
export {route as GET,route as POST,route as PUT,route as PATCH,route as DELETE,route as OPTIONS,route as HEAD};
