export function configureNoonlaunch(r){
 if(r.origin!=='https://noonlaunch.com'||r.noonlaunchConfigured||r.steps.length!==27)return false;
 const mappings=[['Website URL','website'],['Product name','name'],['Tagline','tagline'],['Product description','description'],['Logo','logo']];
 if(r.fields.length!==5)return false;
 r.fields.forEach((f,i)=>Object.assign(f,{label:mappings[i][0],productKey:mappings[i][1]}));
 const s=r.steps[21];delete s.fieldId;s.valueSource='recorded';s.value='free';r.fields[0].lines=[8];r.fields[0].recordedSamples=[r.fields[0].sample];
 r.name='NoonLaunch';r.formProfile='noonlaunch-v210';r.signinRequired=true;r.allowedOrigins=['https://noonlaunch.com','https://www.noonlaunch.com'];r.noonlaunchConfigured=true;r.revision++;return true;
}

export function patchNoonlaunchSession(recipe) {
 if (!recipe.noonlaunchConfigured || recipe.noonlaunchSessionSeparated) return false;
 const s = recipe.steps;
 if (s.length !== 27 || s[3].op !== 'auth' || s[4].op !== 'auth') return false;
 const ready = 'noonlaunch=product-website';
 for (const [index, target] of [[1, 'linkText=Login'], [2, 'linkText=Continue with Google'], [3, 'google=account'], [4, 'google=continue']]) {
  const step = s[index];
  const siteAction=index===1?'platform-login-entry':index===2?'platform-google-entry':'platform-auth-check';
  Object.assign(step, {op:index<=2?'click':'auth', recordedTarget:step.target, target, authAfterTarget:'noonlaunch=session', siteAction});
  delete step.authEntry;
 }
 recipe.signinMethods=['google'];
 s[3].auth = {initialProbe:true, probe:'https://noonlaunch.com/submit', ready:'noonlaunch=session', google:'platform=google', openLogin:'linkText=Login'};
 for (const block of recipe.authBlocks) block.afterTarget = ready;
 Object.assign(s[5], {op:'wait', target:ready});
 delete s[5].siteAction;
 delete s[5].url;
 const controls = {
  14:'noonlaunch=product-logo',15:'noonlaunch=product-logo',16:'noonlaunch=product-logo',
  17:'noonlaunch=categories',18:'noonlaunch=categories',19:'noonlaunch=categories',
  20:'noonlaunch=product-next',21:'noonlaunch=plan',22:'noonlaunch=plan',23:'noonlaunch=plan',
  24:'noonlaunch=launch-next',25:'noonlaunch=review',26:'noonlaunch=confirm',
 };
 for (const [index,target] of Object.entries(controls)) {
  s[index].recordedTarget = s[index].target;
  s[index].target = target;
 }
 for (const i of [14,15]) s[i].op = 'wait'; // The upload owns the file input.
 recipe.fields.push(
  {id:'noon_categories',label:'Categories',type:'list',maxItems:3,required:true,help:'Enter the exact category labels from NoonLaunch.'},
  {id:'noon_plan',label:'Launch plan',type:'select',widget:'radio',options:['Free','Premium','Spotlight'].map(label=>({label,value:label})),required:true,defaultValue:'Free'},
 );
 Object.assign(s[17],{op:'chooseOptions',fieldId:'noon_categories',valueSource:'client',choice:{kind:'noon-categories'}});
 for (const i of [18,19,22,23]) s[i].op='wait';
 Object.assign(s[21],{op:'chooseOptions',fieldId:'noon_plan',valueSource:'client',choice:{kind:'noon-plan'}});
 s[20].siteAction='noonlaunch-product-next';
 s[24].paidChoice='noon_plan';
 s[26].siteAction='confirmed-submit';
 recipe.noonlaunchSessionSeparated = true;
 recipe.revision++;
 return true;
}
