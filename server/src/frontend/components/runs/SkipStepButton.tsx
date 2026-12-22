'use client';

export function SkipStepButton({disabled=false,onSkip}:{disabled?:boolean;onSkip:()=>void}){
  return <button type="button" disabled={disabled} onClick={onSkip} title="Record this step as manually skipped and continue on the same platform." className="btn disabled:opacity-50">Skip Step</button>;
}
