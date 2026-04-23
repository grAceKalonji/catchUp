import { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import { supabase } from '../../lib/supabase'
import Card, { CardBody } from '../../components/ui/Card'
import Button from '../../components/ui/Button'

export default function NewClass() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const [form, setForm] = useState({ class_name: '', subject: '', period: '' })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  function set(field) {
    return e => setForm(prev => ({ ...prev, [field]: e.target.value }))
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    setLoading(true)
    const { data, error: err } = await supabase.from('classes').insert({
      teacher_id: profile.id,
      class_name: form.class_name,
      subject: form.subject,
      period: form.period || null,
    }).select().single()

    setLoading(false)
    if (err) { setError(err.message); return }
    navigate(`/teacher/classes/${data.id}`)
  }

  return (
    <div className="max-w-lg">
      <Link to="/teacher" className="text-sm text-slate-400 hover:text-slate-600 mb-2 inline-block">
        ← Back
      </Link>
      <h1 className="text-2xl font-bold text-slate-900 mb-6">Create a new class</h1>

      <Card>
        <CardBody>
          {error && (
            <div className="mb-4 px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">{error}</div>
          )}
          <form onSubmit={handleSubmit} className="space-y-4">
            <Field label="Class name" required>
              <input
                type="text" required value={form.class_name} onChange={set('class_name')}
                placeholder="e.g. AP Biology – Section A"
                className="input"
              />
            </Field>
            <Field label="Subject" required>
              <input
                type="text" required value={form.subject} onChange={set('subject')}
                placeholder="e.g. Biology"
                className="input"
              />
            </Field>
            <Field label="Period (optional)">
              <input
                type="text" value={form.period} onChange={set('period')}
                placeholder="e.g. 3"
                className="input"
              />
            </Field>
            <div className="flex gap-3 pt-2">
              <Button type="submit" loading={loading}>Create class</Button>
              <Link to="/teacher"><Button variant="secondary" type="button">Cancel</Button></Link>
            </div>
          </form>
        </CardBody>
      </Card>
    </div>
  )
}

function Field({ label, required, children }) {
  return (
    <div>
      <label className="block text-sm font-medium text-slate-700 mb-1.5">
        {label}{required && <span className="text-red-400 ml-0.5">*</span>}
      </label>
      {children}
    </div>
  )
}
