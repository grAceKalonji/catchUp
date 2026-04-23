import axios from 'axios'
import { supabase } from './supabase'
import { isAuthBypassEnabled, getStoredDevRole } from './devAuth'

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:8000',
})

// Attach Supabase JWT to every request
api.interceptors.request.use(async (config) => {
  if (isAuthBypassEnabled()) {
    // Backend must set DEV_BYPASS_AUTH=true and use the same dev user id as Supabase RLS / inserts.
    config.headers['X-CatchUp-Dev-Role'] = getStoredDevRole()
    delete config.headers.Authorization
    return config
  }
  const { data: { session } } = await supabase.auth.getSession()
  if (session?.access_token) {
    config.headers.Authorization = `Bearer ${session.access_token}`
  }
  return config
})

export default api
