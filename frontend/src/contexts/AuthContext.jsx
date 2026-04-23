import { createContext, useContext, useEffect, useState, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import {
  isAuthBypassEnabled,
  getStoredDevRole,
  setStoredDevRole,
  buildDevUser,
  buildDevProfile,
} from '../lib/devAuth'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const bypass = isAuthBypassEnabled()

  const [user, setUser] = useState(() =>
    bypass ? buildDevUser(getStoredDevRole()) : null
  )
  const [profile, setProfile] = useState(() =>
    bypass ? buildDevProfile(getStoredDevRole()) : null
  )
  const [loading, setLoading] = useState(!bypass)

  const setDevRole = useCallback(
    role => {
      if (!bypass) return
      setStoredDevRole(role)
      setUser(buildDevUser(role))
      setProfile(buildDevProfile(role))
    },
    [bypass]
  )

  useEffect(() => {
    if (bypass) return

    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null)
      if (session?.user) {
        setLoading(true)
        fetchProfile(session.user.id)
      } else {
        setLoading(false)
      }
    })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      setUser(session?.user ?? null)
      if (session?.user) {
        if (event === 'TOKEN_REFRESHED') {
          return
        }
        setLoading(true)
        fetchProfile(session.user.id)
      } else {
        setProfile(null)
        setLoading(false)
      }
    })

    return () => subscription.unsubscribe()
  }, [bypass])

  async function ensureProfileRow(user) {
    const meta = user.user_metadata || {}
    const fullName =
      String(meta.full_name || '').trim() || user.email?.split('@')[0] || 'User'
    const role = meta.role === 'teacher' ? 'teacher' : 'student'
    const school = meta.school_name ? String(meta.school_name).trim() : null

    const { data, error } = await supabase
      .from('profiles')
      .insert({
        id: user.id,
        full_name: fullName,
        email: user.email || '',
        role,
        school_name: school || null,
      })
      .select()
      .single()

    if (error) {
      const isDuplicate =
        error.code === '23505' ||
        String(error.message || '').toLowerCase().includes('duplicate key')
      if (isDuplicate) {
        const { data: existing } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', user.id)
          .maybeSingle()
        return existing
      }
      console.error('ensureProfileRow', error)
      return null
    }
    return data
  }

  async function fetchProfile(userId) {
    try {
      const {
        data: { user: authUser },
        error: authErr,
      } = await supabase.auth.getUser()
      if (authErr || !authUser || authUser.id !== userId) {
        setProfile(null)
        return
      }

      let row = null
      const sel = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle()
      if (sel.error) {
        console.warn('fetchProfile profiles.select', sel.error)
      } else if (sel.data) {
        row = sel.data
      }

      if (!row) {
        const { data: rpcData, error: rpcErr } = await supabase.rpc('fetch_my_profile')
        if (rpcErr) {
          console.warn('fetchProfile fetch_my_profile', rpcErr)
        } else if (rpcData) {
          row = Array.isArray(rpcData) ? rpcData[0] : rpcData
          if (row && typeof row === 'string') {
            try {
              row = JSON.parse(row)
            } catch {
              row = null
            }
          }
        }
      }

      if (!row) {
        row = await ensureProfileRow(authUser)
      }

      setProfile(row)
    } finally {
      setLoading(false)
    }
  }

  async function signIn(email, password) {
    if (bypass) return { data: { user: null, session: null }, error: null }
    return supabase.auth.signInWithPassword({ email, password })
  }

  async function signUp({ email, password, fullName, role, schoolName }) {
    if (bypass) return { data: { session: null }, error: null }
    return supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName.trim(),
          role,
          ...(schoolName?.trim() ? { school_name: schoolName.trim() } : {}),
        },
      },
    })
  }

  async function signOut() {
    if (bypass) return { error: null }
    return supabase.auth.signOut()
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        loading,
        signIn,
        signUp,
        signOut,
        isAuthBypass: bypass,
        setDevRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}
