import { useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'

export default function DevRoleSwitcher() {
  const { isAuthBypass, profile, setDevRole } = useAuth()
  const navigate = useNavigate()

  if (!isAuthBypass) return null

  function choose(role) {
    setDevRole(role)
    navigate(role === 'teacher' ? '/teacher' : '/student', { replace: true })
  }

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-1 rounded-lg border border-amber-200 bg-amber-50/95 px-2 py-2 shadow-lg backdrop-blur-sm">
      <p className="px-1 text-[10px] font-semibold uppercase tracking-wide text-amber-800">
        Dev — preview as
      </p>
      <div className="flex gap-1">
        <button
          type="button"
          onClick={() => choose('teacher')}
          className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
            profile?.role === 'teacher'
              ? 'bg-navy-700 text-white'
              : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'
          }`}
        >
          Teacher
        </button>
        <button
          type="button"
          onClick={() => choose('student')}
          className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
            profile?.role === 'student'
              ? 'bg-navy-700 text-white'
              : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'
          }`}
        >
          Student
        </button>
      </div>
    </div>
  )
}
