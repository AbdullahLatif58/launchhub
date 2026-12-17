export function patchLateSites(r){
 if(r.lateSitesPatched)return false;
 const s=r.steps;
 if(r.noonlaunchConfigured&&s.length===27){
  const fields=r.fields; Object.assign(fields[2],{validation:{minLength:10,maxLength:70},help:'10–70 characters'});Object.assign(fields[3],{validation:{maxLength:600},help:'Maximum 600 characters'});
  for(const step of s.slice(1,5))step.authAfterTarget='noonlaunch=session';for(const b of r.authBlocks)b.afterTarget='noonlaunch=session';
  s[5].op='goto';s[5].url='https://noonlaunch.com/submit';delete s[5].target;
  // The second screen reuses the same positional XPath as the website field.
  // Never dispatch a plan action until the launch screen is proven.
  s[21].op='click';s[21].target='noonlaunch=free-plan';delete s[21].value;delete s[21].valueSource;delete s[21].fieldId;
  for(const i of [22,23,24]){s[i].target='noonlaunch=launch:'+s[i].target;}
  s[20].siteAction='noonlaunch-next';
  for(const i of [25,26])s[i].target='noonlaunch=launch:'+s[i].target;
 }else if(r.shipgrowthAuthPatched&&s.length===18){s[11].timeout=60000;s[16].timeout=60000;}
 else return false;
 r.lateSitesPatched=true;r.revision++;return true;
}
