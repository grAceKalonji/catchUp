import { useEffect, useState } from 'react'
import { useParams, Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import { supabase } from '../../lib/supabase'
import api from '../../lib/api'
import Card, { CardBody } from '../../components/ui/Card'
import Button from '../../components/ui/Button'
import Spinner from '../../components/ui/Spinner'

export default function QuizPage() {
  const { quizId } = useParams()
  const { profile } = useAuth()
  const navigate = useNavigate()
  const [quiz, setQuiz] = useState(null)
  const [questions, setQuestions] = useState([])
  const [answers, setAnswers] = useState({})
  const [result, setResult] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function load() {
      const { data } = await supabase
        .from('quizzes')
        .select('*, quiz_questions(*), lesson_packets(id, sessions(classes(class_name)))')
        .eq('id', quizId)
        .single()
      setQuiz(data)
      setQuestions(data?.quiz_questions ?? [])
      setLoading(false)
    }
    load()
  }, [quizId])

  function select(questionId, option) {
    setAnswers(prev => ({ ...prev, [questionId]: option }))
  }

  async function handleSubmit() {
    setSubmitting(true)
    try {
      const { data } = await api.post(`/quizzes/${quizId}/submit`, { answers })
      setResult(data)
    } catch {
      // Score locally as fallback
      let correct = 0
      questions.forEach(q => { if (answers[q.id] === q.correct_answer) correct++ })
      setResult({ score: correct, total: questions.length })
    }
    setSubmitting(false)
  }

  const allAnswered = questions.length > 0 && questions.every(q => answers[q.id])

  if (loading) return <div className="flex justify-center py-20"><Spinner size="lg" /></div>

  const packetId = quiz?.lesson_packets?.id
  const className = quiz?.lesson_packets?.sessions?.classes?.class_name

  if (result) {
    const pct = Math.round((result.score / result.total) * 100)
    return (
      <div className="max-w-lg mx-auto text-center py-12">
        <div className={`h-24 w-24 rounded-full flex items-center justify-center mx-auto mb-6 text-3xl font-bold ${
          pct >= 70 ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'
        }`}>
          {pct}%
        </div>
        <h1 className="text-2xl font-bold text-slate-900 mb-2">
          {pct >= 70 ? 'Great work!' : 'Keep reviewing'}
        </h1>
        <p className="text-slate-500 mb-8">
          You got {result.score} out of {result.total} questions correct.
        </p>
        <div className="flex gap-3 justify-center">
          {packetId && (
            <Link to={`/student/packets/${packetId}`}>
              <Button variant="secondary">Review lesson</Button>
            </Link>
          )}
          <Link to="/student">
            <Button>Back to dashboard</Button>
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-2xl">
      <Link to={packetId ? `/student/packets/${packetId}` : '/student'}
        className="text-sm text-slate-400 hover:text-slate-600 mb-2 inline-block">
        ← Back to lesson
      </Link>

      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">{quiz?.title ?? 'Lesson Quiz'}</h1>
        {className && <p className="text-slate-500 text-sm mt-1">{className}</p>}
        <p className="text-xs text-slate-400 mt-1">{questions.length} questions</p>
      </div>

      <div className="space-y-4 mb-8">
        {questions.map((q, i) => (
          <Card key={q.id}>
            <CardBody>
              <p className="text-sm font-semibold text-slate-800 mb-3">
                {i + 1}. {q.question_text}
              </p>
              <div className="space-y-2">
                {(q.options_json ?? []).map((opt, j) => (
                  <button
                    key={j}
                    onClick={() => select(q.id, opt)}
                    className={`w-full text-left text-sm px-4 py-2.5 rounded-lg border transition-colors ${
                      answers[q.id] === opt
                        ? 'border-navy-500 bg-navy-50 text-navy-800 font-medium'
                        : 'border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {String.fromCharCode(65 + j)}. {opt}
                  </button>
                ))}
              </div>
            </CardBody>
          </Card>
        ))}
      </div>

      <Button
        onClick={handleSubmit}
        disabled={!allAnswered}
        loading={submitting}
        size="lg"
      >
        Submit quiz
      </Button>
      {!allAnswered && (
        <p className="text-xs text-slate-400 mt-2">Answer all questions to submit.</p>
      )}
    </div>
  )
}
