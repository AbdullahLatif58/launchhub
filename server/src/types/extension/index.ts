import type {RecipeSummary} from '../product';
import type {RunSummary} from '../run';
export interface WorkspaceState {recipes:RecipeSummary[];runs:RunSummary[];runner:Record<string,unknown>;bridgeToken?:string;version?:string;user?:{id:string;email:string;username:string}|null}
