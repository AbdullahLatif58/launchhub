export type CampaignStatus =
  | 'draft'
  | 'ready'
  | 'queued'
  | 'running'
  | 'paused'
  | 'completed'
  | 'partial'
  | 'failed'
  | 'cancelled';

export interface CampaignPlatformRun {
  platformId: string;
  platformName?: string;
  accountId?: string | null;
  status: string;
  runId?: string | null;
  jobId?: string | null;
  errors: string[];
  mappedData?: Record<string, unknown>;
}

export interface CampaignRecord {
  id: string;
  name: string;
  productId?: string | null;
  useCaseId?: string | null;
  loginMechanism?: string;
  platformIds: string[];
  accountIds: Record<string, string>;
  status: CampaignStatus;
  platformRuns: CampaignPlatformRun[];
  createdAt: string;
  updatedAt: string;
}
