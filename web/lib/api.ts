export const API = process.env.API_BASE_URL || 'http://localhost:4000/api/v1';
export type Resource = { id: string; title: string; description: string; venue: string; seatsLeft: number; capacity: number };
