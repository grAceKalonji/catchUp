import { NavLink, useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'

const teacherLinks = [
  { to: '/teacher', label: 'Dashboard', icon: HomeIcon, end: true },
  { to: '/teacher/classes', label: 'My Classes', icon: ClassIcon },
]

const studentLinks = [
  { to: '/student', label: 'Catch Up', icon: HomeIcon, end: true },
]

export default function Sidebar() {
  const { profile, signOut, isAuthBypass } = useAuth()
  const navigate = useNavigate()
  const links = profile?.role === 'teacher' ? teacherLinks : studentLinks

  async function handleSignOut() {
    await signOut()
    navigate('/login')
  }

  return (
    <aside className="w-60 shrink-0 flex flex-col bg-white border-r border-slate-200 min-h-screen">
      {/* Logo */}
      <div className="px-5 py-5 border-b border-slate-100">
        <span className="text-xl font-bold text-navy-800 tracking-tight">catchUp</span>
        <p className="text-xs text-slate-400 mt-0.5 capitalize">{profile?.role} portal</p>
      </div>

      {/* Nav */}
      <nav className="flex-1 px-3 py-4 space-y-1">
        {links.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `sidebar-link${isActive ? ' active' : ''}`
            }
          >
            <Icon className="h-4 w-4 shrink-0" />
            {label}
          </NavLink>
        ))}
      </nav>

      {/* User info + sign out */}
      <div className="px-4 py-4 border-t border-slate-100">
        <p className="text-sm font-medium text-slate-800 truncate">{profile?.full_name}</p>
        <p className="text-xs text-slate-400 truncate mb-3">{profile?.email}</p>
        {isAuthBypass ? (
          <p className="text-xs text-amber-700/90">Auth bypass — use dev controls (corner)</p>
        ) : (
          <button
            onClick={handleSignOut}
            className="text-xs text-slate-500 hover:text-red-600 transition-colors"
          >
            Sign out
          </button>
        )}
      </div>
    </aside>
  )
}

function HomeIcon({ className }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
    </svg>
  )
}

function ClassIcon({ className }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
    </svg>
  )
}
