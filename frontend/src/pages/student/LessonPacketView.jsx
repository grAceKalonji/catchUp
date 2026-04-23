import { useEffect, useState } from 'react'
import { useParams, Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import { supabase } from '../../lib/supabase'
import Card, { CardBody, CardHeader } from '../../components/ui/Card'
import Button from '../../components/ui/Button'
import Spinner from '../../components/ui/Spinner'

export default function LessonPacketView() {
  const { packetId } = useParams()
  const { profile } = useAuth()
  const navigate = useNavigate()
  const [packet, setPacket] = useState(null)
  const [quiz, setQuiz] = useState(null)
  const [tab, setTab] = useState('summary')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function load() {
      const [{ data: p }, { data: q }] = await Promise.all([
        supabase
          .from('lesson_packets')
          .select('*, sessions(session_date, classes(class_name, subject))')
          .eq('id', packetId)
          .single(),
        supabase
          .from('quizzes')
          .select('id, title, question_count')
          .eq('lesson_packet_id', packetId)
          .maybeSingle(),
      ])
      setPacket(p)
      setQuiz(q)
      setLoading(false)
    }
    load()
  }, [packetId])

  if (loading) return <div className="flex justify-center py-20"><Spinner size="lg" /></div>

  const keyPoints = packet?.key_points_json ?? []
  const sessionDate = packet?.sessions?.session_date
    ? new Date(packet.sessions.session_date).toLocaleDateString('en-US', {
        weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
      })
    : ''

  return (
    <div>
      <Link to="/student" className="text-sm text-slate-400 hover:text-slate-600 mb-2 inline-block">
        ← Back to dashboard
      </Link>

      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">{packet?.sessions?.classes?.class_name}</h1>
        <p className="text-slate-500 text-sm mt-1">
          {packet?.sessions?.classes?.subject} · {sessionDate}
        </p>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-slate-200 mb-6">
        {['summary', 'transcript'].map(t => (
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
            <CardHeader><h2 className="text-sm font-semibold text-slate-700">Lesson Summary</h2></CardHeader>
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

          {quiz && (
            <div className="mt-6 p-5 rounded-xl bg-navy-50 border border-navy-100 flex items-center justify-between">
              <div>
                <p className="font-semibold text-navy-800">Ready to test yourself?</p>
                <p className="text-sm text-navy-600 mt-0.5">{quiz.question_count} question quiz based on this lesson.</p>
              </div>
              <Button onClick={() => navigate(`/student/quiz/${quiz.id}`)}>
                Start quiz →
              </Button>
            </div>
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
    </div>
  )
}
