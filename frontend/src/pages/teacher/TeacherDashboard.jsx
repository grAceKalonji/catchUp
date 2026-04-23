import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import { supabase } from '../../lib/supabase'
import Card, { CardBody } from '../../components/ui/Card'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import Spinner from '../../components/ui/Spinner'

export default function TeacherDashboard() {
  const { profile } = useAuth()
  const [classes, setClasses] = useState([])
  const [requests, setRequests] = useState([])
  const [actionLoadingId, setActionLoadingId] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function load() {
      const [{ data: classData }, { data: requestData }] = await Promise.all([
        supabase
          .from('classes')
          .select('*, enrollments(count)')
          .eq('teacher_id', profile.id)
          .order('created_at', { ascending: false }),
        supabase
          .from('class_invitations')
          .select('*, classes(id, class_name, subject)')
          .eq('teacher_id', profile.id)
          .eq('requested_by_role', 'student')
          .eq('status', 'pending')
          .order('created_at', { ascending: false }),
      ])
      setClasses(classData ?? [])
      setRequests(requestData ?? [])
      setLoading(false)
    }
    if (profile) load()
  }, [profile])

  async function handleRespond(invite, nextStatus) {
    setActionLoadingId(invite.id)
    if (nextStatus === 'accepted') {
      const { error: enrollErr } = await supabase.from('enrollments').insert({
        class_id: invite.class_id,
        student_id: invite.student_id,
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
      .update({ status: nextStatus, responded_at: new Date().toISOString() })
      .eq('id', invite.id)
    setActionLoadingId(null)
    if (error) {
      alert(error.message)
      return
    }

    setRequests(prev => prev.filter(x => x.id !== invite.id))
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Good morning, {profile?.full_name?.split(' ')[0]}</h1>
          <p className="text-slate-500 text-sm mt-1">Here are your active classes</p>
        </div>
        <Link to="/teacher/classes/new">
          <Button>
            <PlusIcon className="h-4 w-4" />
            New Class
          </Button>
        </Link>
      </div>

      {loading ? (
        <div className="flex justify-center py-20"><Spinner size="lg" /></div>
      ) : (
        <>
          {requests.length > 0 && (
            <section className="mb-8">
              <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wide mb-3">
                Join requests
              </h2>
              <div className="space-y-3">
                {requests.map(invite => (
                  <Card key={invite.id}>
                    <CardBody className="flex items-center justify-between gap-3">
                      <div>
                        <p className="font-medium text-slate-800">{invite.student_email}</p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          requests to join {invite.classes?.class_name}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          loading={actionLoadingId === invite.id}
                          onClick={() => handleRespond(invite, 'accepted')}
                        >
                          Accept
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={actionLoadingId === invite.id}
                          onClick={() => handleRespond(invite, 'declined')}
                        >
                          Decline
                        </Button>
                      </div>
                    </CardBody>
                  </Card>
                ))}
              </div>
            </section>
          )}

          {classes.length === 0 ? (
            <EmptyState />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {classes.map(cls => (
                <ClassCard key={cls.id} cls={cls} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

function ClassCard({ cls }) {
  const studentCount = cls.enrollments?.[0]?.count ?? 0
  return (
    <Link to={`/teacher/classes/${cls.id}`}>
      <Card className="hover:border-navy-300 hover:shadow-md transition-all cursor-pointer group">
        <CardBody>
          <div className="flex items-start justify-between mb-3">
            <div className="h-10 w-10 rounded-lg bg-navy-50 flex items-center justify-center">
              <BookIcon className="h-5 w-5 text-navy-600" />
            </div>
            <Badge variant="blue">{cls.period ? `Period ${cls.period}` : cls.subject}</Badge>
          </div>
          <h3 className="font-semibold text-slate-800 group-hover:text-navy-700 transition-colors">
            {cls.class_name}
          </h3>
          <p className="text-sm text-slate-500 mt-0.5">{cls.subject}</p>
          <p className="text-xs text-slate-400 mt-3">{studentCount} student{studentCount !== 1 ? 's' : ''} enrolled</p>
        </CardBody>
      </Card>
    </Link>
  )
}

function EmptyState() {
  return (
    <div className="text-center py-20">
      <div className="h-16 w-16 rounded-2xl bg-navy-50 flex items-center justify-center mx-auto mb-4">
        <BookIcon className="h-8 w-8 text-navy-400" />
      </div>
      <h3 className="text-slate-700 font-medium mb-1">No classes yet</h3>
      <p className="text-slate-400 text-sm mb-4">Create your first class to get started.</p>
      <Link to="/teacher/classes/new">
        <Button>
          <PlusIcon className="h-4 w-4" /> New Class
        </Button>
      </Link>
    </div>
  )
}

function PlusIcon({ className }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
    </svg>
  )
}

function BookIcon({ className }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
    </svg>
  )
}
