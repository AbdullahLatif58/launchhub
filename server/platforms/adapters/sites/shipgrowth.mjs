export function configureShipgrowth(r){
 if(r.origin!=='https://shipgrowth.dev'||r.shipgrowthConfigured||r.steps.length!==17)return false;
 r.name='ShipGrowth';r.formProfile='shipgrowth-v210';r.signinRequired=true;r.allowedOrigins=['https://shipgrowth.dev','https://www.shipgrowth.dev'];
 const field=r.fields.find(f=>f.target==='id=pro-website');if(!field)return false;
 Object.assign(field,{label:'Product website URL',productKey:'website'});
 r.fields.push({id:'shipgrowth_plan',label:'Publishing plan',type:'fixed',fixedValue:'Free – Queue ($0)',required:false},{id:'shipgrowth_date',label:'Publication date',type:'fixed',fixedValue:'Earliest available free slot',required:false});
 const s=r.steps;
 // Begin with the actual submission URL to reuse an authenticated session.
 s[0].url='https://shipgrowth.dev/submit/free-submit';s[0].siteAction='shipgrowth-start';
 for(const step of s.slice(1,8)){step.authBlockId='shipgrowth-auth';step.authAfterTarget='id=pro-website';step.authAfterStepId=s[9].id;if(step.op==='click')step.authEntry=true;}
 // No popup switch is needed when the existing session was reused. The
 // restricted Google helper handles the OAuth tab when authentication is needed.
 s[1].op='log';s[1].message='Account menu housekeeping omitted to preserve the current session.';delete s[1].target;delete s[1].authEntry;
 s[2].op='log';s[2].message='Continue to sign-in only if required.';delete s[2].target;delete s[2].authEntry;
 s[3].target='shipgrowth=login';s[4].target='shipgrowth=google';
 s[5].op='auth';s[5].auth=true;delete s[5].tabIndex;
 r.authBlocks=[{id:'shipgrowth-auth',entryStepIds:s.slice(1,5).map(x=>x.id),authStepIds:s.slice(5,8).map(x=>x.id),afterStepId:s[9].id,afterTarget:'id=pro-website'}];
 s[15].target='shipgrowth=queue-dropdown';s[15].siteAction='shipgrowth-open';
 s[16].target='shipgrowth=available-slot';s[16].siteAction='shipgrowth-slot';
 r.steps.push({id:'shipgrowth-publish',line:17,op:'click',target:'shipgrowth=free-publish',siteAction:'shipgrowth-publish',augmentation:'Submit the selected free slot only; verify receipt before completion.'});
 r.shipgrowthConfigured=true;r.revision++;return true;
}

export function patchShipgrowthAuth(r){
 if(!r.shipgrowthConfigured||r.shipgrowthAuthPatched||r.steps.length!==18)return false;
 const s=r.steps;
 s[0].url='https://shipgrowth.dev/';r.startUrl=s[0].url;
 for(const step of s.slice(1,8))step.authAfterTarget='shipgrowth=session';
 for(const block of r.authBlocks)block.afterTarget='shipgrowth=session';
 s[11].target='shipgrowth=analyze';s[11].siteAction='shipgrowth-analyze';
 for(const step of s.slice(12,15)){step.op='log';step.message='Continue on the authenticated submission tab.';delete step.target;delete step.tabIndex;}
 r.shipgrowthAuthPatched=true;r.revision++;return true;
}
