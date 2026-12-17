export interface UseCase {
  id: string;
  name: string;
  description: string;
  category: string | string[];
  targetAudience: string;
  problemSolved: string;
  features: string[];
  languages: string[];
  techStack: string[];
  frameworks: string[];
  libraries: string[];
  databases: string[];
  hosting: string[];
  platforms: string[];
  platformTypes: string[];
  tags: string[];
  loginMechanism: string;
  requiredInputs: string[];
  optionalInputs: string[];
  expectedWorkflow: string;
  createdAt: string;
  updatedAt: string;
}
