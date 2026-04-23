import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import { supabase } from '../../lib/supabase'
import Card, { CardBody } from '../../components/ui/Card'
import Badge from '../../components/ui/Badge'
import Spinner from '../../components/ui/Spinner'

export default function StudentDashboard() {
  const { profile } = useAuth()
  const [activeTab, setActiveTab] = useState('catchup')
  const [items, setItems] = useState([])
  const [enrolledClasses, setEnrolledClasses] = useState([])
  const [teacherEmail, setTeacherEmail] = useState('')
  const [teacherClasses, setTeacherClasses] = useState([])
  const [teacherLookupError, setTeacherLookupError] = useState('')
  const [teacherLookupLoading, setTeacherLookupLoading] = useState(false)
  const [invites, setInvites] = useState([])
  const [actionLoadingId, setActionLoadingId] = useState(null)
  const [loading, setLoading] = useState(true)

  const loadEnrolledClasses = useCallback(async () => {
    if (!profile?.id) return
    const { data, error } = await supabase
      .from('enrollments')
      .select(
        `
        id,
        created_at,
        status,
        classes (
          id,
          class_name,
          subject,
          period,
          sessions (
            id,
            session_date,
            had_absence,
            attendance ( student_id, attendance_status ),
            lesson_packets ( id, status )
          )
        )
      `
      )
      .eq('student_id', profile.id)
      .eq('status', 'active')
      .order('created_at', { ascending: false })

    if (error) {
      console.error('loadEnrolledClasses', error)
      setEnrolledClasses([])
      return
    }

    const rows = (data ?? [])
      .map(row => {
        const cls = row.classes
        if (!cls) return null
        const sessions = (cls.sessions ?? []).slice().sort((a, b) => {
          const da = new Date(a.session_date).getTime()
          const db = new Date(b.session_date).getTime()
          return db - da
        })
        return {
          enrollmentId: row.id,
          enrolledAt: row.created_at,
          class: {
            id: cls.id,
            class_name: cls.class_name,
            subject: cls.subject,
            period: cls.period,
          },
          sessions,
        }
      })
      .filter(Boolean)

    setEnrolledClasses(rows)
  }, [profile?.id])

  const load = useCallback(async () => {
    if (!profile) return
    setLoading(true)

    const [{ data }, { data: invitesById }, { data: invitesByEmail }] = await Promise.all([
      supabase
        .from('attendance')
        .select(
          `
          session_id,
          sessions (
            id, session_date,
            classes ( class_name, subject ),
            lesson_packets ( id, status, summary )
          )
        `
        )
        .eq('student_id', profile.id)
        .eq('attendance_status', 'absent')
        .order('session_id', { ascending: false }),
      supabase
        .from('class_invitations')
        .select('*, classes(id, class_name, subject)')
        .eq('requested_by_role', 'teacher')
        .eq('status', 'pending')
        .eq('student_id', profile.id),
      supabase
        .from('class_invitations')
        .select('*, classes(id, class_name, subject)')
        .eq('requested_by_role', 'teacher')
        .eq('status', 'pending')
        .eq('student_email', profile.email),
    ])

    const enriched = (data ?? [])
      .filter(row => row.sessions?.lesson_packets?.some(p => p.status === 'ready'))
      .map(row => {
        const packet = row.sessions.lesson_packets.find(p => p.status === 'ready')
        return { session: row.sessions, packet }
      })

    const packetIds = enriched.map(r => r.packet.id)
    const { data: attempts } = packetIds.length
      ? await supabase
          .from('quiz_attempts')
          .select('quiz_id, quizzes(lesson_packet_id)')
          .eq('student_id', profile.id)
          .in('quizzes.lesson_packet_id', packetIds)
      : { data: [] }

    const completedPacketIds = new Set(
      (attempts ?? []).map(a => a.quizzes?.lesson_packet_id).filter(Boolean)
    )

    setItems(enriched.map(r => ({ ...r, completed: completedPacketIds.has(r.packet.id) })))

    const inviteMap = new Map()
    for (const row of [...(invitesById ?? []), ...(invitesByEmail ?? [])]) {
      inviteMap.set(row.id, row)
    }
    setInvites([...inviteMap.values()])

    await loadEnrolledClasses()
    setLoading(false)
  }, [profile, loadEnrolledClasses])

  useEffect(() => {
    load()
  }, [load])

  async function handleFindTeacherClasses(e) {
    e.preventDefault()
    setTeacherLookupError('')
    setTeacherClasses([])
    const email = teacherEmail.trim().toLowerCase()
    if (!email) return

    setTeacherLookupLoading(true)
    const { data: teacherId, error: teacherErr } = await supabase.rpc('lookup_teacher_by_email', {
      p_email: email,
    })
    if (teacherErr) {
      setTeacherLookupLoading(false)
      setTeacherLookupError(teacherErr.message)
      return
    }
    if (!teacherId) {
      setTeacherLookupLoading(false)
      setTeacherLookupError('No teacher found for that email.')
      return
    }

    const { data: foundClasses, error: classErr } = await supabase
      .from('classes')
      .select('id, class_name, subject, period, teacher_id')
      .eq('teacher_id', teacherId)
      .order('created_at', { ascending: false })
    setTeacherLookupLoading(false)
    if (classErr) {
      setTeacherLookupError(classErr.message)
      return
    }
    setTeacherClasses(foundClasses ?? [])
  }

  async function handleRequestJoin(cls) {
    const { error } = await supabase.from('class_invitations').insert({
      class_id: cls.id,
      teacher_id: cls.teacher_id,
      teacher_email: teacherEmail.trim().toLowerCase(),
      student_id: profile.id,
      student_email: profile.email,
      requested_by_role: 'student',
      status: 'pending',
    })
    if (error) {
      alert(error.message)
      return
    }
    alert('Request sent to teacher.')
  }

  async function handleRespond(invite, status) {
    setActionLoadingId(invite.id)
    if (status === 'accepted') {
      const { error: enrollErr } = await supabase.from('enrollments').insert({
        class_id: invite.class_id,
        student_id: profile.id,
        status: 'active',
      })
      if (enrollErr && enrollErr.code !== '23505') {
        setActionLoadingId(null)
        alert(enrollErr.message)
        return
      }
    }

    const { error } = await supabase
      .from('class_invitations')
      .update({ status, responded_at: new Date().toISOString() })
      .eq('id', invite.id)
    setActionLoadingId(null)
    if (error) {
      alert(error.message)
      return
    }

    setInvites(prev => prev.filter(x => x.id !== invite.id))
    if (status === 'accepted') {
      await loadEnrolledClasses()
      setActiveTab('classes')
    }
  }

  const pending = items.filter(i => !i.completed)
  const done = items.filter(i => i.completed)

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Welcome back, {profile?.full_name?.split(' ')[0]}</h1>
        <p className="text-slate-500 text-sm mt-1">
          {activeTab === 'catchup'
            ? pending.length === 0
              ? "You're all caught up!"
              : `You have ${pending.length} lesson${pending.length > 1 ? 's' : ''} to catch up on.`
            : `${enrolledClasses.length} enrolled class${enrolledClasses.length !== 1 ? 'es' : ''}`}
        </p>
      </div>

      <div className="flex gap-1 rounded-lg bg-slate-100 p-1 mb-8 w-full max-w-md">
        <button
          type="button"
          onClick={() => setActiveTab('catchup')}
          className={`flex-1 py-2 text-sm font-medium rounded-md transition-colors ${
            activeTab === 'catchup'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Catch up
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveTab('classes')
            void loadEnrolledClasses()
          }}
          className={`flex-1 py-2 text-sm font-medium rounded-md transition-colors ${
            activeTab === 'classes'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Classes
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <Spinner size="lg" />
        </div>
      ) : activeTab === 'classes' ? (
        <ClassesTab enrolledClasses={enrolledClasses} profileId={profile.id} />
      ) : (
        <CatchUpTab
          teacherEmail={teacherEmail}
          setTeacherEmail={setTeacherEmail}
          teacherLookupLoading={teacherLookupLoading}
          teacherLookupError={teacherLookupError}
          teacherClasses={teacherClasses}
          onFindTeacherClasses={handleFindTeacherClasses}
          onRequestJoin={handleRequestJoin}
          invites={invites}
          actionLoadingId={actionLoadingId}
          onRespond={handleRespond}
          pending={pending}
          done={done}
          itemsLength={items.length}
        />
      )}
    </div>
  )
}

function CatchUpTab({
  teacherEmail,
  setTeacherEmail,
  teacherLookupLoading,
  teacherLookupError,
  teacherClasses,
  onFindTeacherClasses,
  onRequestJoin,
  invites,
  actionLoadingId,
  onRespond,
  pending,
  done,
  itemsLength,
}) {
  return (
    <>
      <section className="mb-8">
        <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wide mb-3">Join a class</h2>
        <Card>
          <CardBody>
            <form onSubmit={onFindTeacherClasses} className="flex gap-2">
              <input
                type="email"
                required
                value={teacherEmail}
                onChange={e => setTeacherEmail(e.target.value)}
                className="input"
                placeholder="teacher@gmail.com"
              />
              <button
                type="submit"
                disabled={teacherLookupLoading}
                className="px-4 py-2 rounded-lg bg-navy-700 text-white text-sm font-medium disabled:opacity-60"
              >
                {teacherLookupLoading ? 'Searching...' : 'Find'}
              </button>
            </form>
            {teacherLookupError && <p className="mt-2 text-xs text-red-600">{teacherLookupError}</p>}
            {teacherClasses.length > 0 && (
              <ul className="mt-3 space-y-2">
                {teacherClasses.map(cls => (
                  <li
                    key={cls.id}
                    className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2"
                  >
                    <div>
                      <p className="text-sm font-medium text-slate-800">{cls.class_name}</p>
                      <p className="text-xs text-slate-500">
                        {cls.subject}
                        {cls.period ? ` · Period ${cls.period}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRequestJoin(cls)}
                      className="px-3 py-1.5 rounded-md bg-slate-900 text-white text-xs font-medium"
                    >
                      Request join
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </section>

      {invites.length > 0 && (
        <section className="mb-8">
          <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wide mb-3">Invitations</h2>
          <div className="space-y-3">
            {invites.map(invite => (
              <Card key={invite.id}>
                <CardBody className="flex items-center justify-between gap-3">
                  <div>
                    <p className="font-medium text-slate-800">{invite.classes?.class_name}</p>
                    <p className="text-xs text-slate-500 mt-0.5">From {invite.teacher_email}</p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={actionLoadingId === invite.id}
                      onClick={() => onRespond(invite, 'accepted')}
                      className="px-3 py-1.5 rounded-md bg-navy-700 text-white text-xs font-medium disabled:opacity-60"
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      disabled={actionLoadingId === invite.id}
                      onClick={() => onRespond(invite, 'declined')}
                      className="px-3 py-1.5 rounded-md bg-slate-100 text-slate-700 text-xs font-medium disabled:opacity-60"
                    >
                      Decline
                    </button>
                  </div>
                </CardBody>
              </Card>
            ))}
          </div>
        </section>
      )}

      {pending.length > 0 && (
        <section className="mb-8">
          <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wide mb-3">To catch up</h2>
          <div className="space-y-3">
            {pending.map(({ session, packet }) => (
              <PacketCard key={packet.id} session={session} packet={packet} completed={false} />
            ))}
          </div>
        </section>
      )}

      {done.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wide mb-3">Completed</h2>
          <div className="space-y-3">
            {done.map(({ session, packet }) => (
              <PacketCard key={packet.id} session={session} packet={packet} completed={true} />
            ))}
          </div>
        </section>
      )}

      {itemsLength === 0 && pending.length === 0 && done.length === 0 && (
        <div className="text-center py-16">
          <div className="h-16 w-16 rounded-2xl bg-green-50 flex items-center justify-center mx-auto mb-4">
            <CheckIcon className="h-8 w-8 text-green-400" />
          </div>
          <h3 className="text-slate-700 font-medium mb-1">All caught up</h3>
          <p className="text-slate-400 text-sm">No missed lessons to review right now.</p>
        </div>
      )}
    </>
  )
}

function ClassesTab({ enrolledClasses, profileId }) {
  if (enrolledClasses.length === 0) {
    return (
      <div className="text-center py-16 border border-dashed border-slate-200 rounded-2xl bg-slate-50/50">
        <p className="text-slate-600 text-sm font-medium">No classes yet</p>
        <p className="text-slate-400 text-xs mt-1 max-w-sm mx-auto">
          Accept a teacher invite or use <span className="font-medium text-slate-500">Catch up</span> to request joining a
          class.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-8">
      {enrolledClasses.map(({ enrollmentId, enrolledAt, class: cls, sessions }) => (
        <section key={enrollmentId}>
          <div className="flex items-baseline justify-between gap-4 mb-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">{cls.class_name}</h2>
              <p className="text-sm text-slate-500">
                {cls.subject}
                {cls.period ? ` · Period ${cls.period}` : ''}
              </p>
            </div>
            <p className="text-xs text-slate-400 shrink-0">
              Enrolled {new Date(enrolledAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
            </p>
          </div>

          {sessions.length === 0 ? (
            <Card>
              <CardBody>
                <p className="text-sm text-slate-500 text-center py-6">No sessions in this class yet.</p>
              </CardBody>
            </Card>
          ) : (
            <Card>
              <CardBody className="p-0 overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 text-left text-xs font-semibold uppercase tracking-wide text-slate-400">
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Your status</th>
                      <th className="px-4 py-3">Lesson</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sessions.map(session => (
                      <SessionHistoryRow key={session.id} session={session} profileId={profileId} />
                    ))}
                  </tbody>
                </table>
              </CardBody>
            </Card>
          )}
        </section>
      ))}
    </div>
  )
}

function SessionHistoryRow({ session, profileId }) {
  const dateStr = new Date(session.session_date).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })

  const myAttendance = (session.attendance ?? []).find(a => a.student_id === profileId)
  const status = myAttendance?.attendance_status ?? '—'
  const packet = (session.lesson_packets ?? [])[0]

  let lessonCell
  if (status === 'absent' && packet?.status === 'ready') {
    lessonCell = (
      <Link to={`/student/packets/${packet.id}`} className="text-navy-700 hover:underline font-medium">
        Open packet
      </Link>
    )
  } else if (status === 'absent' && packet) {
    lessonCell = <span className="text-slate-500 capitalize">{packet.status}</span>
  } else if (status === 'absent') {
    lessonCell = <span className="text-slate-400">No packet</span>
  } else if (status === 'present') {
    lessonCell = <span className="text-slate-400">—</span>
  } else {
    lessonCell = <span className="text-slate-400">Not recorded</span>
  }

  return (
    <tr>
      <td className="px-4 py-3 text-slate-800 whitespace-nowrap">{dateStr}</td>
      <td className="px-4 py-3">
        {status === '—' ? (
          <span className="text-slate-400">—</span>
        ) : (
          <Badge variant={status === 'absent' ? 'yellow' : 'green'}>{status === 'absent' ? 'Absent' : 'Present'}</Badge>
        )}
      </td>
      <td className="px-4 py-3">{lessonCell}</td>
    </tr>
  )
}

function PacketCard({ session, packet, completed }) {
  const date = new Date(session.session_date).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })

  return (
    <Link to={`/student/packets/${packet.id}`}>
      <Card className="hover:border-navy-300 hover:shadow-md transition-all cursor-pointer group">
        <CardBody className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div
              className={`h-10 w-10 rounded-lg flex items-center justify-center shrink-0 ${
                completed ? 'bg-green-50' : 'bg-navy-50'
              }`}
            >
              {completed ? (
                <CheckIcon className="h-5 w-5 text-green-500" />
              ) : (
                <BookOpenIcon className="h-5 w-5 text-navy-600" />
              )}
            </div>
            <div>
              <p className="font-medium text-slate-800 group-hover:text-navy-700 transition-colors">
                {session.classes?.class_name}
              </p>
              <p className="text-xs text-slate-400 mt-0.5">
                {session.classes?.subject} · {date}
              </p>
            </div>
          </div>
          <Badge variant={completed ? 'green' : 'yellow'}>{completed ? 'Completed' : 'Not started'}</Badge>
        </CardBody>
      </Card>
    </Link>
  )
}

function CheckIcon({ className }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
    </svg>
  )
}

function BookOpenIcon({ className }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
      />
    </svg>
  )
}
