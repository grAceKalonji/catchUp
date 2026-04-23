const STORAGE_KEY = 'catchup_dev_role'

/** Dev preview: skip Supabase auth. On in `vite dev`, or set VITE_DEV_BYPASS_AUTH=true. */
export function isAuthBypassEnabled() {
  return import.meta.env.VITE_DEV_BYPASS_AUTH === 'true'
}

export function getStoredDevRole() {
  const r = localStorage.getItem(STORAGE_KEY)
  return r === 'teacher' || r === 'student' ? r : 'teacher'
}

export function setStoredDevRole(role) {
  localStorage.setItem(STORAGE_KEY, role)
}

export const DEV_USER_ID = '00000000-0000-4000-8000-000000000001'

export function buildDevUser(role) {
  return {
    id: DEV_USER_ID,
    email: 'dev@catchup.local',
    user_metadata: { full_name: 'Dev User', role },
  }
}

export function buildDevProfile(role) {
  return {
    id: DEV_USER_ID,
    full_name: 'Dev User',
    email: 'dev@catchup.local',
    role,
    school_name: 'Local dev',
    created_at: new Date().toISOString(),
  }
}
