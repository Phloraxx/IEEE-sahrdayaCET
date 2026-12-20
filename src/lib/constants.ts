export const APP_URL = 'https://ieeesahrdaya.com'

export const USER_ROLES = ['admin', 'chair', 'user', 'content', 'execom'] as const
export type UserRole = (typeof USER_ROLES)[number]
