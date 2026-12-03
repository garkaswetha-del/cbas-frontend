export const SCHOOLS = [
  {
    id: 'nanjangudu',
    name: 'Wisdom School, Nanjangudu',
    location: 'Nanjangudu',
    api: 'http://3.109.213.129:3001',
  },
  {
    id: 'krnagar',
    name: 'Wisdom School, KR Nagar',
    location: 'KR Nagar',
    api: 'http://3.109.213.129:3002',
  },
  // TEMPORARY — local structure-viewing only, points at a throwaway empty local
  // database (no real data). Remove this entry once done.
  {
    id: 'local-test',
    name: 'LOCAL TEST (throwaway DB, no data)',
    location: 'Local',
    api: 'http://localhost:3000',
  },
] as const;

export type School = typeof SCHOOLS[number];
