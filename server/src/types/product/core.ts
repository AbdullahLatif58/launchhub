export type Asset = {assetId:string;name?:string;type?:string;size?:number};
export type FieldValue = string | boolean | string[] | Asset | Asset[] | null | undefined;
export type FieldValues = Record<string,FieldValue>;
