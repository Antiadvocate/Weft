export const jobs: Record<string, string>
export function jobOf(system: string): string
export function answer(system: string, user: string, twist?: Record<string, unknown>): string
