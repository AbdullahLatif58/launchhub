// Read-only product mapping defaults for the supplied recordings. This is not an
// execution adapter: it never changes a selector, click, valueSource, or step.
// Positional fields with unknown meaning intentionally remain unmapped.
export const platformDefaults={
 'nxgntools.com':{name:'NXGN Tools',fields:{
  'xpath=//*[@id="tool-submit-form"]/div/div/div[2]/label/div/div/input':'website',
  'xpath=//*[@id="tool-submit-form"]/div/div/label/div/input':'name',
  'xpath=//*[@id="tool-submit-form"]/div/div/label[2]/div/input':'tagline',
  'xpath=//*[@id="tool-submit-form"]/div/div/div/div/input':'logo',
  'xpath=//*[@id="tool-submit-form"]/div/div[2]/div/div/input':'screenshots'}},
 'tinylaunch.com':{name:'TinyLaunch',fieldIds:{handle:'makerHandle'},fields:{'xpath=/html/body/div/main/div/form/div/fieldset[4]/div/div/div/div[2]/div/textarea':'description'}},
 'alternativeto.net':{name:'AlternativeTo',fields:{'id=socialLinks.10.url':'socialLinkedIn'}},
 'directree.io':{name:'Directree',fields:{'id=tool-url':'website'}},
 'findasaas.com':{name:'FindASaaS',fieldIds:{findasaas_tag_1:'tag1',findasaas_tag_2:'tag2',findasaas_tag_3:'tag3'}},
 'curateclick.com':{name:'CurateClick',fieldIds:{curateclick_category:'category'},fields:{'id=_r_e_-form-item':'website','id=_r_f_-form-item':'name','id=_r_g_-form-item':'description','id=_r_h_-tags':'tags'}},
 'openhunts.com':{name:'OpenHunts',fieldIds:{pricing:'pricingModel',platforms:'platformTypes'}},
 'trylaunch.ai':{name:'TryLaunch',fieldIds:{submissionType:'launchType',platforms:'platformTypes'}},
 'sideprojectors.com':{name:'SideProjectors',fieldIds:{projectPurpose:'listingPurpose',projectType:'projectType',markets:'markets'}},
 'aipulse.fyi':{name:'AI Pulse',layout:'single',signinRequired:false}
};
export function platformDefault(recipe){try{return platformDefaults[new URL(recipe.origin).hostname.replace(/^www\./,'')]}catch{return undefined}}
