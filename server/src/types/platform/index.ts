import type { MissingRequirementItem } from '../forms';

export interface WorkflowEntry {
  id: string;
  platformId: string;
  jobId?: string | null;
  status: string;
  errors: string[];
  runId?: string | null;
  runStatus?: string | null;
}

export interface WorkflowBatch {
  id: string;
  productId: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  entries: WorkflowEntry[];
}

export interface PlatformAccountSummary {
  id: string;
  platformId: string;
  label: string;
  email: string | null;
  authMode: string;
  status: string;
  isDefault: boolean;
  configured: boolean;
  lastVerifiedAt: string | null;
}

export interface AccountPlatform {
  id: string;
  platformKey: string;
  name: string;
  origin: string;
  authModes: string[];
  loginUrl: string;
  signupUrl: string | null;
}

export interface PlatformRequirementAnalysis {
  valid: boolean;
  missing: MissingRequirementItem[];
  perPlatform: Record<
    string,
    {
      platformId: string;
      platformName: string;
      valid: boolean;
      mappedCategory?: string | string[] | null;
      mappedTags?: string[];
      missing: MissingRequirementItem[];
    }
  >;
}
