export const SCHOOLS = [
  {
    id: 'nanjangudu',
    name: 'Wisdom School, Nanjangudu',
    location: 'Nanjangudu',
    api: '/api/nanjangudu',
  },
  {
    id: 'krnagar',
    name: 'Wisdom School, KR Nagar',
    location: 'KR Nagar',
    api: '/api/krnagar',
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
