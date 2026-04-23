import { useEffect, useState } from 'react'
import { useNavigate, useParams, Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import Card, { CardBody } from '../../components/ui/Card'
import Button from '../../components/ui/Button'

export default function NewSession() {
  const { classId } = useParams()
  const navigate = useNavigate()
  const [cls, setCls] = useState(null)
  const [students, setStudents] = useState([])
  const [sessionDate, setSessionDate] = useState(new Date().toISOString().split('T')[0])
  const [absentIds, setAbsentIds] = useState(new Set())
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    async function load() {
      const [{ data: classData }, { data: enrollData }] = await Promise.all([
        supabase.from('classes').select('*').eq('id', classId).single(),
        supabase
          .from('enrollments')
          .select('*, profiles(id, full_name, email)')
          .eq('class_id', classId)
          .eq('status', 'active'),
      ])
      setCls(classData)
      setStudents(enrollData ?? [])
    }
    load()
  }, [classId])

  function toggleAbsent(studentId) {
    setAbsentIds(prev => {
      const next = new Set(prev)
      next.has(studentId) ? next.delete(studentId) : next.add(studentId)
      return next
    })
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    setLoading(true)

    const hadAbsence = absentIds.size > 0

    // 1. Create session
    const { data: session, error: sessionErr } = await supabase
      .from('sessions')
      .insert({ class_id: classId, session_date: sessionDate, had_absence: hadAbsence, recording_status: 'pending' })
      .select().single()

    if (sessionErr) { setError(sessionErr.message); setLoading(false); return }

    // 2. Save attendance for all students
    const attendanceRows = students.map(({ profiles: s }) => ({
      session_id: session.id,
      student_id: s.id,
      attendance_status: absentIds.has(s.id) ? 'absent' : 'present',
    }))

    if (attendanceRows.length > 0) {
      await supabase.from('attendance').insert(attendanceRows)
    }

    setLoading(false)
    navigate(`/teacher/sessions/${session.id}`)
  }

  return (
    <div className="max-w-lg">
      <Link to={`/teacher/classes/${classId}`} className="text-sm text-slate-400 hover:text-slate-600 mb-2 inline-block">
        ← Back to {cls?.class_name}
      </Link>
      <h1 className="text-2xl font-bold text-slate-900 mb-6">New Session</h1>

      <Card>
        <CardBody>
          {error && (
            <div className="mb-4 px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">{error}</div>
          )}
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Session date</label>
              <input
                type="date" required value={sessionDate} onChange={e => setSessionDate(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-navy-500 focus:border-transparent"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Mark absent students
              </label>
              <p className="text-xs text-slate-400 mb-3">Check students who were not present today.</p>

              {students.length === 0 ? (
                <p className="text-sm text-slate-400 italic">No students enrolled in this class yet.</p>
              ) : (
                <div className="space-y-2">
                  {students.map(({ profiles: s }) => s && (
                    <label key={s.id} className="flex items-center gap-3 p-3 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={absentIds.has(s.id)}
                        onChange={() => toggleAbsent(s.id)}
                        className="h-4 w-4 text-navy-600 rounded border-slate-300 focus:ring-navy-500"
                      />
                      <div>
                        <p className="text-sm font-medium text-slate-800">{s.full_name}</p>
                        <p className="text-xs text-slate-400">{s.email}</p>
                      </div>
                    </label>
                  ))}
                </div>
              )}

              {absentIds.size > 0 && (
                <p className="text-xs text-amber-600 mt-2 font-medium">
                  {absentIds.size} student{absentIds.size > 1 ? 's' : ''} marked absent — a lesson packet will be generated.
                </p>
              )}
            </div>

            <div className="flex gap-3 pt-2">
              <Button type="submit" loading={loading}>Save & Continue</Button>
              <Link to={`/teacher/classes/${classId}`}>
                <Button variant="secondary" type="button">Cancel</Button>
              </Link>
            </div>
          </form>
        </CardBody>
      </Card>
    </div>
  )
}
