export const AUTH_STATES=Object.freeze([
  'AUTH_INITIALIZING','AUTH_CHECKING_SESSION','AUTH_ALREADY_AUTHENTICATED','AUTH_REQUIRED',
  'AUTH_LOGIN_STARTED','AUTH_PROVIDER_DETECTED','AUTH_WAITING_FOR_ACCOUNT','AUTH_WAITING_FOR_CONSENT',
  'AUTH_WAITING_FOR_VERIFICATION','AUTH_WAITING_FOR_REDIRECT','AUTH_VERIFYING_SESSION','AUTH_SUCCESS',
  'AUTH_TIMEOUT','AUTH_CANCELLED','AUTH_FAILED'
]);
export const DEFAULT_AUTH_POLICY=Object.freeze({pageReadyTimeoutMs:8000,loginInitiationTimeoutMs:32000,callbackSettleTimeoutMs:12000,userInteractionTimeoutMs:600000,observationIntervalMs:750});

const terminal=new Set(['AUTH_SUCCESS','AUTH_TIMEOUT','AUTH_CANCELLED','AUTH_FAILED']);
const transitions={
  AUTH_INITIALIZING:['AUTH_CHECKING_SESSION','AUTH_CANCELLED','AUTH_FAILED'],
  AUTH_CHECKING_SESSION:['AUTH_CHECKING_SESSION','AUTH_ALREADY_AUTHENTICATED','AUTH_REQUIRED','AUTH_VERIFYING_SESSION','AUTH_FAILED','AUTH_TIMEOUT','AUTH_CANCELLED'],
  AUTH_ALREADY_AUTHENTICATED:['AUTH_VERIFYING_SESSION','AUTH_FAILED','AUTH_TIMEOUT','AUTH_CANCELLED'],
  AUTH_REQUIRED:['AUTH_LOGIN_STARTED','AUTH_PROVIDER_DETECTED','AUTH_WAITING_FOR_ACCOUNT','AUTH_WAITING_FOR_CONSENT','AUTH_WAITING_FOR_VERIFICATION','AUTH_WAITING_FOR_REDIRECT','AUTH_VERIFYING_SESSION','AUTH_CANCELLED','AUTH_FAILED','AUTH_TIMEOUT'],
  AUTH_LOGIN_STARTED:['AUTH_PROVIDER_DETECTED','AUTH_WAITING_FOR_ACCOUNT','AUTH_WAITING_FOR_CONSENT','AUTH_WAITING_FOR_VERIFICATION','AUTH_WAITING_FOR_REDIRECT','AUTH_VERIFYING_SESSION','AUTH_CANCELLED','AUTH_FAILED','AUTH_TIMEOUT'],
  AUTH_PROVIDER_DETECTED:['AUTH_WAITING_FOR_ACCOUNT','AUTH_WAITING_FOR_CONSENT','AUTH_WAITING_FOR_VERIFICATION','AUTH_WAITING_FOR_REDIRECT','AUTH_VERIFYING_SESSION','AUTH_CANCELLED','AUTH_FAILED','AUTH_TIMEOUT'],
  AUTH_WAITING_FOR_ACCOUNT:['AUTH_WAITING_FOR_ACCOUNT','AUTH_WAITING_FOR_CONSENT','AUTH_WAITING_FOR_VERIFICATION','AUTH_WAITING_FOR_REDIRECT','AUTH_VERIFYING_SESSION','AUTH_CANCELLED','AUTH_FAILED','AUTH_TIMEOUT'],
  AUTH_WAITING_FOR_CONSENT:['AUTH_WAITING_FOR_ACCOUNT','AUTH_WAITING_FOR_CONSENT','AUTH_WAITING_FOR_VERIFICATION','AUTH_WAITING_FOR_REDIRECT','AUTH_VERIFYING_SESSION','AUTH_CANCELLED','AUTH_FAILED','AUTH_TIMEOUT'],
  AUTH_WAITING_FOR_VERIFICATION:['AUTH_WAITING_FOR_VERIFICATION','AUTH_WAITING_FOR_REDIRECT','AUTH_VERIFYING_SESSION','AUTH_CANCELLED','AUTH_FAILED','AUTH_TIMEOUT'],
  AUTH_WAITING_FOR_REDIRECT:['AUTH_WAITING_FOR_ACCOUNT','AUTH_WAITING_FOR_CONSENT','AUTH_WAITING_FOR_REDIRECT','AUTH_WAITING_FOR_VERIFICATION','AUTH_VERIFYING_SESSION','AUTH_CANCELLED','AUTH_FAILED','AUTH_TIMEOUT'],
  AUTH_VERIFYING_SESSION:['AUTH_VERIFYING_SESSION','AUTH_WAITING_FOR_REDIRECT','AUTH_SUCCESS','AUTH_CANCELLED','AUTH_FAILED','AUTH_TIMEOUT'],
  AUTH_SUCCESS:[],AUTH_TIMEOUT:['AUTH_CHECKING_SESSION'],AUTH_CANCELLED:[],AUTH_FAILED:['AUTH_CHECKING_SESSION'],
};

export function initialAuthState(at=new Date().toISOString()){
  return {state:'AUTH_INITIALIZING',reason:null,provider:null,evidence:null,verifiedTarget:null,transitionId:null,startedAt:at,updatedAt:at,attempt:0};
}
export function authTransitionAllowed(from,to){return AUTH_STATES.includes(to)&&Boolean(transitions[from]?.includes(to));}
export function isTerminalAuthState(state){return terminal.has(state);}
export function applyAuthTransition(current,input,at=new Date().toISOString()){
  const state=input?.state;
  if(!authTransitionAllowed(current?.state||'AUTH_INITIALIZING',state)){
    const error=new Error(`Invalid authentication transition: ${current?.state||'AUTH_INITIALIZING'} → ${state}.`);error.code='AUTH_TRANSITION_INVALID';throw error;
  }
  if(state==='AUTH_SUCCESS'&&(input.evidence!=='protected-target'||typeof input.verifiedTarget!=='string'||!input.verifiedTarget)){
    const error=new Error('Authentication success requires a verified protected platform target.');error.code='AUTH_EVIDENCE_REQUIRED';throw error;
  }
  return {
    ...(current||initialAuthState(at)),state,reason:typeof input.reason==='string'?input.reason.slice(0,120):null,
    provider:input.provider==='google'?'google':input.provider==='email-password'?'email-password':null,
    evidence:state==='AUTH_SUCCESS'?'protected-target':typeof input.evidence==='string'?input.evidence.slice(0,80):null,
    verifiedTarget:state==='AUTH_SUCCESS'?input.verifiedTarget:null,
    transitionId:input.transitionId,updatedAt:at,
    attempt:state==='AUTH_LOGIN_STARTED'?(current?.attempt||0)+1:(current?.attempt||0)
  };
}
