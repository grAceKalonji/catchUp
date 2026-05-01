import { useEffect, useState } from 'react'
import { useParams, Link, useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import Card, { CardBody, CardHeader } from '../../components/ui/Card'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import Spinner from '../../components/ui/Spinner'

export default function LessonPacketReview() {
  const { packetId } = useParams()
  const navigate = useNavigate()
  const [packet, setPacket] = useState(null)
  const [quiz, setQuiz] = useState(null)
  const [questions, setQuestions] = useState([])
  const [tab, setTab] = useState('summary')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    async function load() {
      const [{ data: p }, { data: q }] = await Promise.all([
        supabase.from('lesson_packets').select('*, sessions(session_date, class_id, classes(class_name))').eq('id', packetId).single(),
        supabase.from('quizzes').select('*, quiz_questions(*)').eq('lesson_packet_id', packetId).maybeSingle(),
      ])
      setPacket(p)
      if (q) { setQuiz(q); setQuestions(q.quiz_questions ?? []) }
      setLoading(false)
    }
    load()
  }, [packetId])

  async function handleApprove() {
    setSaving(true)
    await supabase.from('lesson_packets').update({ status: 'ready' }).eq('id', packetId)
    setSaving(false)
    navigate(`/teacher/classes/${packet.sessions.class_id}`)
  }

  async function handleDelete() {
    if (!confirm('Delete this lesson packet? This cannot be undone.')) return
    await supabase.from('lesson_packets').delete().eq('id', packetId)
    navigate(`/teacher/classes/${packet.sessions.class_id}`)
  }

  if (loading) return <div className="flex justify-center py-20"><Spinner size="lg" /></div>

  const keyPoints = packet?.key_points_json ?? []
  const sessionDate = packet?.sessions?.session_date
    ? new Date(packet.sessions.session_date).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
    : ''

  return (
    <div>
      <Link to={`/teacher/classes/${packet?.sessions?.class_id}`} className="text-sm text-slate-400 hover:text-slate-600 mb-2 inline-block">
        ← Back to class
      </Link>

      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Lesson Packet Review</h1>
          <p className="text-slate-500 text-sm mt-1">
            {packet?.sessions?.classes?.class_name} · {sessionDate}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="danger" size="sm" onClick={handleDelete}>Delete</Button>
          {packet?.status === 'ready' ? (
            <Button size="sm" variant="secondary" disabled>
              Sent to students
            </Button>
          ) : (
            <Button size="sm" loading={saving} onClick={handleApprove}>
              Approve & send to students
            </Button>
          )}
        </div>
      </div>

      {(packet?.status === 'draft' || packet?.status === 'pending') && (
        <div className="mb-6 px-4 py-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800">
          Review the summary, transcript, and quiz below. Once you're satisfied, click <strong>Approve & send to students</strong> — absent students will be notified and the packet will become visible to them.
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 border-b border-slate-200 mb-6">
        {['summary', 'transcript', 'quiz'].map(t => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-2 text-sm font-medium capitalize border-b-2 -mb-px transition-colors ${
              tab === t
                ? 'border-navy-600 text-navy-700'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === 'summary' && (
        <div className="space-y-4">
          <Card>
            <CardHeader><h2 className="text-sm font-semibold text-slate-700">AI Summary</h2></CardHeader>
            <CardBody>
              <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">{packet?.summary}</p>
            </CardBody>
          </Card>

          {keyPoints.length > 0 && (
            <Card>
              <CardHeader><h2 className="text-sm font-semibold text-slate-700">Key Points</h2></CardHeader>
              <CardBody>
                <ul className="space-y-2">
                  {keyPoints.map((point, i) => (
                    <li key={i} className="flex gap-3 text-sm text-slate-700">
                      <span className="shrink-0 h-5 w-5 rounded-full bg-navy-100 text-navy-700 flex items-center justify-center text-xs font-bold">{i + 1}</span>
                      {point}
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>
          )}
        </div>
      )}

      {tab === 'transcript' && (
        <Card>
          <CardHeader><h2 className="text-sm font-semibold text-slate-700">Full Transcript</h2></CardHeader>
          <CardBody>
            <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-wrap font-mono">{packet?.transcript}</p>
          </CardBody>
        </Card>
      )}

      {tab === 'quiz' && (
        <div className="space-y-4">
          {questions.length === 0 ? (
            <p className="text-slate-400 text-sm">No quiz generated.</p>
          ) : (
            questions.map((q, i) => (
              <Card key={q.id}>
                <CardBody>
                  <p className="text-sm font-semibold text-slate-800 mb-3">Q{i + 1}. {q.question_text}</p>
                  <ul className="space-y-1.5">
                    {(q.options_json ?? []).map((opt, j) => (
                      <li
                        key={j}
                        className={`text-sm px-3 py-2 rounded-lg ${
                          opt === q.correct_answer
                            ? 'bg-green-50 text-green-700 font-medium border border-green-200'
                            : 'text-slate-600 bg-slate-50'
                        }`}
                      >
                        {String.fromCharCode(65 + j)}. {opt}
                      </li>
                    ))}
                  </ul>
                </CardBody>
              </Card>
            ))
          )}
        </div>
      )}
    </div>
  )
}
