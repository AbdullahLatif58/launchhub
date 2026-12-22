export async function api(path,method='GET',body){
  const headers={'X-LaunchHub':'1'};if(body!==undefined)headers['Content-Type']='application/json';
  const response=await fetch(path,{method,headers,cache:'no-store',body:body===undefined?undefined:JSON.stringify(body)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Object.assign(new Error(data.error||`Request failed (${response.status}).`),{status:response.status,details:data.details});
  return data;
}
export const host=value=>{try{return new URL(value).hostname.replace(/^www\./,'').toLowerCase()}catch{return 'Website'}};
export const safeUrl=value=>{try{const u=new URL(value);return ['https:','http:'].includes(u.protocol)?u.href:null}catch{return null}};
export const terminal=status=>['completed','verified','pending_verification','cancelled','skipped'].includes(status);
export const statusLabels={ready:'Ready to start',running:'In progress',paused:'Needs your attention',needs_attention:'Needs attention',failed:'Could not finish',cancelled:'Cancelled',completed:'Steps completed',verified:'Submission verified',pending_verification:'Check your email to verify',queued:'Queued',dispatching:'Starting',active:'Running',attention:'Needs attention',finished:'Completed',skipped:'Skipped',idle:'Idle'};
export const actionLabels={goto:'Opening the website',switchTab:'Opening the next tab',click:'Continuing on the website',fill:'Adding your product details',type:'Adding your product details',upload:'Uploading your files',chooseOptions:'Applying platform choices',select:'Applying platform choices',check:'Applying platform choices',uncheck:'Applying platform choices',hover:'Continuing on the website',wait:'Waiting for the website',log:'Checking progress',auth:'Website sign-in',setBoolean:'Setting pricing options',featureList:'Adding key features'};
export const names={'betterlaunch.co':'BetterLaunch','trylaunch.ai':'TryLaunch','openhunts.com':'OpenHunts','tinystartups.com':'Tiny Startups','tools.launchllama.co':'Launch Llama','sideprojectors.com':'SideProjectors','noonlaunch.com':'NoonLaunch','aipulse.fyi':'AI Pulse','alternativeto.net':'AlternativeTo','directree.io':'Directree','findasaas.com':'FindASaaS','nxgntools.com':'NXGN Tools','tinylaunch.com':'TinyLaunch'};
export function groupSites(recipes){const groups=new Map();for(const r of recipes||[]){const domain=host(r.origin||r.startUrl);if(!groups.has(domain))groups.set(domain,{domain,name:names[domain]||domain,attempts:[]});groups.get(domain).attempts.push(r)}return [...groups.values()].sort((a,b)=>a.name.localeCompare(b.name));}
export function bridge(type,data={}){window.postMessage({source:'launchhub-dashboard',type,...data},location.origin)}
export function fileBase64(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(new Error('Could not read file'));reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.readAsDataURL(file)})}
