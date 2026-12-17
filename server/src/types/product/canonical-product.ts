import type { Asset, FieldValue } from './core';

export interface CanonicalSeoInfo {
  metaTitle?: string;
  metaDescription?: string;
  keywords?: string[];
}

export interface CanonicalSocialLinks {
  twitter?: string;
  linkedin?: string;
  facebook?: string;
  instagram?: string;
  youtube?: string;
  github?: string;
  discord?: string;
}

/** Shared canonical product details across all forms, platforms, campaigns, and extension execution. */
export interface CanonicalProduct {
  name: string;
  website: string;
  tagline?: string;
  shortDescription?: string;
  longDescription?: string;
  description?: string;
  category?: string | string[];
  categories?: string[];
  tags?: string | string[];
  platforms?: string[];
  platformTypes?: string[];
  pricingModel?: string;
  price?: string;
  freePlan?: boolean;
  freeTrial?: boolean;
  languages?: string[];
  techStack?: string[];
  buildStack?: string[];
  frameworks?: string[];
  libraries?: string[];
  databases?: string[];
  hosting?: string[];
  useCases?: string[];
  targetUsers?: string;
  audience?: string;
  features?: string[];
  email?: string;
  logo?: Asset | Asset[];
  cover?: Asset | Asset[];
  screenshots?: Asset | Asset[];
  galleryImages?: Asset | Asset[];
  demoVideo?: string;
  videoUrl?: string;
  socialLinks?: CanonicalSocialLinks;
  socialLinkedIn?: string;
  facebook?: string;
  twitter?: string;
  instagram?: string;
  youtube?: string;
  github?: string;
  seo?: CanonicalSeoInfo;
  metaTitle?: string;
  metaDescription?: string;
  markets?: string[];
  loginMechanism?: string;
  platformFields: Record<string, FieldValue | unknown>;
}
