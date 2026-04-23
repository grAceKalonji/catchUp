import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import Card, { CardBody } from '../../components/ui/Card'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import Spinner from '../../components/ui/Spinner'

const STATUS_CONFIG = {
  pending:     { label: 'Pending',     variant: 'yellow' },
  processing:  { label: 'Processing',  variant: 'blue'   },
  ready:       { label: 'Ready',       variant: 'green'  },
  failed:      { label: 'Failed',      variant: 'red'    },
  no_absence:  { label: 'No absence',  variant: 'default'},
}

export default function ClassDetail() {
  const { classId } = useParams()
  const { profile } = useAuth()
  const [cls, setCls] = useState(null)
  const [sessions, setSessions] = useState([])
  const [students, setStudents] = useState([])
  const [invites, setInvites] = useState([])
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteLoading, setInviteLoading] = useState(false)
  const [inviteError, setInviteError] = useState('')
  const [inviteSuccess, setInviteSuccess] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function load() {
      const [
        { data: classData },
        { data: sessionData },
        { data: enrollData },
        { data: inviteData },
      ] = await Promise.all([
        supabase.from('classes').select('*').eq('id', classId).single(),
        supabase
          .from('sessions')
          .select('*, lesson_packets(id, status)')
          .eq('class_id', classId)
          .order('session_date', { ascending: false }),
        supabase
          .from('enrollments')
          .select('*, profiles(id, full_name, email)')
          .eq('class_id', classId)
          .eq('status', 'active'),
        supabase
          .from('class_invitations')
          .select('*')
          .eq('class_id', classId)
          .eq('requested_by_role', 'teacher')
          .eq('status', 'pending')
          .order('created_at', { ascending: false }),
      ])
      setCls(classData)
      setSessions(sessionData ?? [])
      setStudents(enrollData ?? [])
      setInvites(inviteData ?? [])
      setLoading(false)
    }
    load()
  }, [classId])

  async function handleInviteStudent(e) {
    e.preventDefault()
    setInviteError('')
    setInviteSuccess('')
    const email = inviteEmail.trim().toLowerCase()
    if (!email) return

    setInviteLoading(true)

    const { data: matchProfile } = await supabase
      .from('profiles')
      .select('id, email, role')
      .eq('email', email)
      .maybeSingle()

    if (matchProfile?.role && matchProfile.role !== 'student') {
      setInviteLoading(false)
      setInviteError('That email belongs to a non-student account.')
      return
    }

    const { error } = await supabase.from('class_invitations').insert({
      class_id: classId,
      teacher_id: profile.id,
      teacher_email: profile.email,
      student_id: matchProfile?.id ?? null,
      student_email: email,
      requested_by_role: 'teacher',
      status: 'pending',
    })

    setInviteLoading(false)
    if (error) {
      setInviteError(error.message)
      return
    }

    setInviteSuccess('Invitation sent.')
    setInviteEmail('')
    const { data: inviteData } = await supabase
      .from('class_invitations')
      .select('*')
      .eq('class_id', classId)
      .eq('requested_by_role', 'teacher')
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
    setInvites(inviteData ?? [])
  }

  if (loading) return <div className="flex justify-center py-20"><Spinner size="lg" /></div>

  return (
    <div>
      {/* Header */}
      <div className="mb-8">
        <Link to="/teacher" className="text-sm text-slate-400 hover:text-slate-600 mb-2 inline-block">
          ← Back to Dashboard
        </Link>
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">{cls?.class_name}</h1>
            <p className="text-slate-500 text-sm mt-1">{cls?.subject} {cls?.period && `· Period ${cls.period}`}</p>
          </div>
          <Link to={`/teacher/classes/${classId}/sessions/new`}>
            <Button>
              <PlusIcon className="h-4 w-4" /> New Session
            </Button>
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-6">
        {/* Sessions list */}
        <div className="col-span-2 space-y-3">
          <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wide mb-4">Sessions</h2>
          {sessions.length === 0 ? (
            <p className="text-slate-400 text-sm py-8 text-center">No sessions yet. Start by creating a new session.</p>
          ) : (
            sessions.map(session => (
              <SessionRow key={session.id} session={session} classId={classId} />
            ))
          )}
        </div>

        {/* Students sidebar */}
        <div>
          <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wide mb-4">
            Students ({students.length})
          </h2>
          <Card>
            <CardBody className="p-0">
              {students.length === 0 ? (
                <p className="text-slate-400 text-sm p-4 text-center">No students enrolled yet.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {students.map(({ profiles: s }) => s && (
                    <li key={s.id} className="px-4 py-3">
                      <p className="text-sm font-medium text-slate-700">{s.full_name}</p>
                      <p className="text-xs text-slate-400">{s.email}</p>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>

          <Card className="mt-4">
            <CardBody>
              <h3 className="text-sm font-semibold text-slate-700 mb-3">Invite student by email</h3>
              {inviteError && (
                <div className="mb-3 px-3 py-2 rounded-md text-xs bg-red-50 border border-red-200 text-red-700">
                  {inviteError}
                </div>
              )}
              {inviteSuccess && (
                <div className="mb-3 px-3 py-2 rounded-md text-xs bg-emerald-50 border border-emerald-200 text-emerald-800">
                  {inviteSuccess}
                </div>
              )}
              <form onSubmit={handleInviteStudent} className="flex gap-2">
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={e => setInviteEmail(e.target.value)}
                  className="input"
                  placeholder="student@email.com"
                />
                <Button type="submit" loading={inviteLoading}>Invite</Button>
              </form>
              {invites.length > 0 && (
                <ul className="mt-3 space-y-2">
                  {invites.map(invite => (
                    <li key={invite.id} className="text-xs text-slate-500">
                      Pending: <span className="font-medium text-slate-700">{invite.student_email}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  )
}

function SessionRow({ session, classId }) {
  const packet = session.lesson_packets?.[0]
  const status = packet?.status ?? (session.had_absence ? 'pending' : 'no_absence')
  const { label, variant } = STATUS_CONFIG[status] ?? STATUS_CONFIG.pending

  return (
    <Card>
      <CardBody className="flex items-center justify-between py-3">
        <div>
          <p className="font-medium text-slate-800">
            {new Date(session.session_date).toLocaleDateString('en-US', {
              weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
            })}
          </p>
          <p className="text-xs text-slate-400 mt-0.5">
            {session.had_absence ? 'Absence recorded' : 'Full attendance'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Badge variant={variant}>{label}</Badge>
          {session.had_absence && (
            <Link to={`/teacher/sessions/${session.id}`}>
              <Button variant="secondary" size="sm">
                {packet?.status === 'ready' ? 'Review' : 'Manage'}
              </Button>
            </Link>
          )}
        </div>
      </CardBody>
    </Card>
  )
}

function PlusIcon({ className }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
    </svg>
  )
}
