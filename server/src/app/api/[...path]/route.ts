import { getApi, dispatchRequest } from '../../../../next-adapter.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
async function route(request:Request){try{return await dispatchRequest(request,await getApi());}catch(error){const failure=error as {name?:string;code?:string};console.error('[LaunchHub API]',failure?.name||'Error',failure?.code||'');return Response.json({error:'Server unavailable. Check the terminal.'},{status:500,headers:{'Cache-Control':'no-store'}});}}
export {route as GET,route as POST,route as PUT,route as PATCH,route as DELETE,route as OPTIONS,route as HEAD};
