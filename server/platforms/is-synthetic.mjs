const fixtureHosts=new Set(['localhost','127.0.0.1','::1','example.test','first.example','one.example','two.example','three.example']);

function hostOf(value){try{return new URL(value).hostname.replace(/^www\./,'').toLowerCase()}catch{return ''}}

export function isSyntheticPlatformRecipe(recipe){
  const origin=hostOf(recipe?.origin||recipe?.startUrl);
  if(fixtureHosts.has(origin)||origin.endsWith('.example')||origin.endsWith('.test'))return true;
  const metadata={...(recipe?.metadata||{}),recordingName:recipe?.recordingName||recipe?.metadata?.recordingName,candidateId:recipe?.candidateId||recipe?.metadata?.candidateId};
  if(origin==='example.com'&&['Test recording','Operator recording'].includes(metadata.recordingName)&&metadata.candidateId==='example-com-1')return true;
  return recipe?.id==='legacy-llama';
}
