export function patchFourSites(r){
 if(r.fourSitesPatched)return false;
 const host=new URL(r.origin).hostname.replace(/^www\./,'');
 const s=r.steps;
 if(host==='directree.io'&&s.length===11){
  if(s[8].target!=='xpath=/html/body/main/div/div[2]/div[6]/button/span'&&s[8].target!=='xpath=/html/body/main/div/div[2]/div[7]/button')return false;
  s[8].target='xpath=/html/body/main/div/div[2]/div[7]/button';s[8].timeout=120000;
 }else if(host==='curateclick.com'&&r.curateclickFinal){
  // Retain all recorded operations and values; replace unstable generated IDs only.
  const map={'id=_r_e_-form-item':'curateclick=website','id=_r_f_-form-item':'curateclick=title','id=_r_g_-form-item':'curateclick=summary','id=_r_h_-category':'curateclick=category','id=_r_h_-pricing':'curateclick=pricing','id=_r_h_-tags':'curateclick=tags','xpath=//*[@id="main-content"]/div/div/div[2]/div[2]/form/div[6]/button':'curateclick=submit','xpath=//*[@id="radix-_r_j_"]/div[4]/button':'curateclick=confirm'};
  for(const step of s)if(map[step.target])step.target=map[step.target];
 }else if(host==='noonlaunch.com'&&r.lateSitesPatched){
  s[5].op='goto';s[5].url='https://noonlaunch.com/submit';s[5].siteAction='noonlaunch-open-submit';delete s[5].target;
  const targets={6:'website',7:'website',8:'name',9:'name',10:'tagline',11:'tagline',12:'description',13:'description'};
  for(const [i,key] of Object.entries(targets))s[i].target='noonlaunch=product-'+key;
 }else if(host==='shipgrowth.dev'&&r.shipgrowthAuthPatched){s[17].timeout=60000;}
 else return false;
 r.fourSitesPatched=true;r.revision++;return true;
}
