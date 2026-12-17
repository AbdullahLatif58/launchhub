export const TECHNOLOGY_GROUPS = [
  { key: 'languages', label: 'Languages' },
  { key: 'frameworks', label: 'Frameworks' },
  { key: 'libraries', label: 'Libraries and Packages' },
  { key: 'databases', label: 'Databases' },
  { key: 'hosting', label: 'Hosting and Infrastructure' },
  { key: 'other', label: 'Other' },
];

export const CANONICAL_TECHNOLOGIES = [
  // Languages
  { label: 'JavaScript', value: 'javascript', group: 'languages' },
  { label: 'TypeScript', value: 'typescript', group: 'languages' },
  { label: 'Python', value: 'python', group: 'languages' },
  { label: 'PHP', value: 'php', group: 'languages' },
  { label: 'Java', value: 'java', group: 'languages' },
  { label: 'Kotlin', value: 'kotlin', group: 'languages' },
  { label: 'Swift', value: 'swift', group: 'languages' },
  { label: 'Dart', value: 'dart', group: 'languages' },
  { label: 'C#', value: 'csharp', group: 'languages' },
  { label: 'C++', value: 'cpp', group: 'languages' },
  { label: 'Go', value: 'go', group: 'languages' },
  { label: 'Rust', value: 'rust', group: 'languages' },

  // Frameworks
  { label: 'React', value: 'react', group: 'frameworks' },
  { label: 'Next.js', value: 'nextjs', group: 'frameworks' },
  { label: 'Vue', value: 'vue', group: 'frameworks' },
  { label: 'Angular', value: 'angular', group: 'frameworks' },
  { label: 'Svelte', value: 'svelte', group: 'frameworks' },
  { label: 'Node.js', value: 'nodejs', group: 'frameworks' },
  { label: 'Express', value: 'express', group: 'frameworks' },
  { label: 'Django', value: 'django', group: 'frameworks' },
  { label: 'Flask', value: 'flask', group: 'frameworks' },
  { label: 'FastAPI', value: 'fastapi', group: 'frameworks' },
  { label: 'Laravel', value: 'laravel', group: 'frameworks' },
  { label: 'Ruby on Rails', value: 'rails', group: 'frameworks' },
  { label: 'Flutter', value: 'flutter', group: 'frameworks' },
  { label: 'React Native', value: 'react_native', group: 'frameworks' },
  { label: '.NET', value: 'dotnet', group: 'frameworks' },

  // Libraries and Packages
  { label: 'Prisma', value: 'prisma', group: 'libraries' },
  { label: 'GraphQL', value: 'graphql', group: 'libraries' },
  { label: 'REST API', value: 'rest_api', group: 'libraries' },

  // Databases
  { label: 'PostgreSQL', value: 'postgresql', group: 'databases' },
  { label: 'MySQL', value: 'mysql', group: 'databases' },
  { label: 'MongoDB', value: 'mongodb', group: 'databases' },
  { label: 'Redis', value: 'redis', group: 'databases' },

  // Hosting and Infrastructure
  { label: 'Docker', value: 'docker', group: 'hosting' },
  { label: 'Kubernetes', value: 'kubernetes', group: 'hosting' },
  { label: 'AWS', value: 'aws', group: 'hosting' },
  { label: 'Azure', value: 'azure', group: 'hosting' },
  { label: 'Google Cloud', value: 'gcp', group: 'hosting' },
  { label: 'Supabase', value: 'supabase', group: 'hosting' },
  { label: 'Firebase', value: 'firebase', group: 'hosting' },
  { label: 'Vercel', value: 'vercel', group: 'hosting' },

  // Other
  { label: 'Other', value: 'other', group: 'other' },
];
