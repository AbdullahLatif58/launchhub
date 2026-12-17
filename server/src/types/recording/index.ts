import type {FieldConfig,FieldValues,Recipe} from '../product';

export interface RecordedStep {
  id?:string;
  op:string;
  line?:number;
  target?:string;
  [key:string]:unknown;
}

export interface RecordingSourceSnapshot {
  id:string;
  hash:string;
  source:string;
  normalizedSource:string;
  audit:unknown;
  adjustments:unknown[];
  actionCount:number;
  createdAt:string;
}

export interface RecordingSnapshot extends Omit<Recipe,'fields'|'savedValues'> {
  fields:FieldConfig[];
  savedValues:FieldValues;
  steps:RecordedStep[];
  sourceId:string;
  sourceHash:string;
}

export type RecordingRevisionSnapshot=RecordingSnapshot;
