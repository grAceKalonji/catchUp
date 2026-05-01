import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import api from '../../lib/api'
import Card, { CardBody, CardHeader } from '../../components/ui/Card'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import Spinner from '../../components/ui/Spinner'

const RECORDER_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
]

function pickRecorderMimeType() {
  if (typeof MediaRecorder === 'undefined') return ''
  for (const mime of RECORDER_MIME_CANDIDATES) {
    if (MediaRecorder.isTypeSupported(mime)) return mime
  }
  return ''
}

function extensionForBlobType(mime) {
  const base = (mime || '').split(';')[0].trim().toLowerCase()
  if (base === 'audio/mp4') return 'm4a'
  if (base === 'audio/webm') return 'webm'
  return 'webm'
}

function formatRecordTime(totalSec) {
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  return `${m}:${s.toString().padStart(2, '0')}`
}

/** Human-readable API error for Axios / network failures */
function formatApiError(err, fallback) {
  const detail = err.response?.data?.detail
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) return detail.map(d => d.msg ?? JSON.stringify(d)).join(' ')
  if (!err.response) {
    if (err.code === 'ERR_NETWORK' || err.message === 'Network Error') {
      return 'Could not reach the API. Check VITE_API_URL and that the backend is running.'
    }
    return err.message || fallback
  }
  return fallback
}

export default function SessionManager() {
  const { sessionId } = useParams()
  const [session, setSession] = useState(null)
  const [packet, setPacket] = useState(null)
  const [absentStudents, setAbsentStudents] = useState([])
  const [file, setFile] = useState(null)
  const [uploading, setUploading] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [error, setError] = useState('')
  const [isRecording, setIsRecording] = useState(false)
  const [recordSeconds, setRecordSeconds] = useState(0)
  const fileRef = useRef()
  const pollRef = useRef()
  const chunksRef = useRef([])
  const mediaRecorderRef = useRef(null)
  const streamRef = useRef(null)
  const tickRef = useRef(null)
  const mountedRef = useRef(true)
  const browserRecordingSupported =
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices?.getUserMedia &&
    typeof MediaRecorder !== 'undefined' &&
    !!pickRecorderMimeType()

  const stopMediaStream = useCallback(() => {
    streamRef.current?.getTracks().forEach(t => t.stop())
    streamRef.current = null
  }, [])

  useEffect(() => {
    loadSession()
    return () => clearInterval(pollRef.current)
  }, [sessionId])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      clearInterval(tickRef.current)
      if (mediaRecorderRef.current?.state === 'recording') {
        try {
          mediaRecorderRef.current.stop()
        } catch {
          /* ignore */
        }
      }
      stopMediaStream()
    }
  }, [stopMediaStream])

  async function loadSession() {
    const [{ data: s }, { data: p }, { data: att }] = await Promise.all([
      supabase.from('sessions').select('*, classes(class_name, subject)').eq('id', sessionId).single(),
      supabase.from('lesson_packets').select('*').eq('session_id', sessionId).maybeSingle(),
      supabase
        .from('attendance')
        .select('*, profiles(full_name, email)')
        .eq('session_id', sessionId)
        .eq('attendance_status', 'absent'),
    ])
    setSession(s)
    setPacket(p)
    setAbsentStudents(att ?? [])

    // Poll while processing
    if (p?.status === 'processing') {
      pollRef.current = setInterval(pollPacket, 4000)
    }
  }

  async function pollPacket() {
    const { data } = await supabase.from('lesson_packets').select('*').eq('session_id', sessionId).maybeSingle()
    setPacket(data)
    if (data?.status !== 'processing') clearInterval(pollRef.current)
  }

  const startRecording = useCallback(async () => {
    setError('')
    if (!browserRecordingSupported) {
      setError('Recording is not supported in this browser. Upload an audio file instead.')
      return
    }
    const mimeType = pickRecorderMimeType()
    setFile(null)
    if (fileRef.current) fileRef.current.value = ''
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      chunksRef.current = []
      const options = mimeType ? { mimeType } : {}
      const recorder = new MediaRecorder(stream, options)
      mediaRecorderRef.current = recorder
      recorder.ondataavailable = e => {
        if (e.data?.size) chunksRef.current.push(e.data)
      }
      recorder.onstop = () => {
        stopMediaStream()
        const chunks = chunksRef.current
        chunksRef.current = []
        mediaRecorderRef.current = null
        const blobType = recorder.mimeType || mimeType || 'audio/webm'
        const baseType = blobType.split(';')[0].trim()
        const blob = new Blob(chunks, { type: baseType })
        if (!mountedRef.current) return
        if (blob.size === 0) {
          setError('Recording was empty. Try again.')
          return
        }
        const ext = extensionForBlobType(baseType)
        const name = `browser-recording-${Date.now()}.${ext}`
        setFile(new File([blob], name, { type: baseType }))
      }
      recorder.start(1000)
      setIsRecording(true)
      setRecordSeconds(0)
      clearInterval(tickRef.current)
      tickRef.current = setInterval(() => setRecordSeconds(s => s + 1), 1000)
    } catch (err) {
      const msg = String(err?.message || err)
      setError(
        msg.toLowerCase().includes('permission') || msg.includes('NotAllowed')
          ? 'Microphone permission was denied.'
          : 'Could not access the microphone.',
      )
      stopMediaStream()
    }
  }, [browserRecordingSupported, stopMediaStream])

  const stopRecording = useCallback(() => {
    clearInterval(tickRef.current)
    tickRef.current = null
    setIsRecording(false)
    const r = mediaRecorderRef.current
    if (r && r.state === 'recording') r.stop()
  }, [])

  async function handleUpload() {
    if (!file) return
    setError('')
    setUploading(true)

    const formData = new FormData()
    formData.append('file', file)

    try {
      // Do not set Content-Type manually: the browser must add the multipart boundary.
      await api.post(`/sessions/${sessionId}/recording`, formData)
      setSession(prev => ({ ...prev, recording_status: 'uploaded' }))
      setUploading(false)
      await loadSession()
    } catch (err) {
      setError(formatApiError(err, 'Upload failed.'))
      setUploading(false)
    }
  }

  async function handleProcess() {
    setError('')
    setProcessing(true)
    try {
      await api.post(`/sessions/${sessionId}/process`)
      setProcessing(false)
      await loadSession()
      // Start polling
      pollRef.current = setInterval(pollPacket, 4000)
    } catch (err) {
      setError(formatApiError(err, 'Processing failed.'))
      setProcessing(false)
    }
  }

  if (!session) return <div className="flex justify-center py-20"><Spinner size="lg" /></div>

  const hasRecording = session.recording_status === 'uploaded'
  const packetStatus = packet?.status
  const isReviewReady = Boolean(packet?.transcript && packet?.summary) && packetStatus !== 'failed'

  return (
    <div className="max-w-2xl">
      <Link
        to={`/teacher/classes/${session.class_id}`}
        className="text-sm text-slate-400 hover:text-slate-600 mb-2 inline-block"
      >
        ← Back to {session.classes?.class_name}
      </Link>

      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            {new Date(session.session_date).toLocaleDateString('en-US', {
              weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
            })}
          </h1>
          <p className="text-slate-500 text-sm mt-1">{session.classes?.subject}</p>
        </div>
        {packetStatus && (
          <StatusBadge status={packetStatus} />
        )}
      </div>

      {error && (
        <div className="mb-4 px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">{error}</div>
      )}

      {/* Absent students */}
      {absentStudents.length > 0 && (
        <Card className="mb-4">
          <CardHeader>
            <h2 className="text-sm font-semibold text-slate-700">Absent students ({absentStudents.length})</h2>
          </CardHeader>
          <CardBody className="p-0">
            <ul className="divide-y divide-slate-100">
              {absentStudents.map(({ profiles: s }) => s && (
                <li key={s.id} className="px-6 py-3 flex items-center gap-2">
                  <div className="h-7 w-7 rounded-full bg-slate-100 flex items-center justify-center text-xs font-medium text-slate-500">
                    {s.full_name?.[0]}
                  </div>
                  <div>
                    <p className="text-sm font-medium text-slate-700">{s.full_name}</p>
                    <p className="text-xs text-slate-400">{s.email}</p>
                  </div>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}

      {/* Step 1: Upload recording */}
      <Card className="mb-4">
        <CardHeader>
          <div className="flex items-center gap-2">
            <StepDot done={hasRecording} number={1} />
            <h2 className="text-sm font-semibold text-slate-700">Upload class recording</h2>
          </div>
        </CardHeader>
        <CardBody>
          {hasRecording ? (
            <p className="text-sm text-green-600 font-medium flex items-center gap-2">
              <CheckIcon className="h-4 w-4" /> Recording uploaded successfully
            </p>
          ) : (
            <div className="space-y-4">
              <p className="text-sm text-slate-500">
                Upload an audio file or record directly in the browser. Supported formats: MP3, WAV, M4A, OGG, and WebM
                (typical for in-browser recording).
              </p>

              <div
                className={`border-2 border-dashed border-slate-200 rounded-lg p-6 text-center transition-colors ${
                  isRecording
                    ? 'opacity-50 pointer-events-none cursor-not-allowed'
                    : 'cursor-pointer hover:border-navy-300'
                }`}
                onClick={() => {
                  if (!isRecording) fileRef.current?.click()
                }}
              >
                <input
                  ref={fileRef}
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  disabled={isRecording}
                  onChange={e => {
                    const f = e.target.files?.[0]
                    setFile(f ?? null)
                  }}
                />
                {file && !isRecording ? (
                  <p className="text-sm text-slate-700 font-medium break-all">{file.name}</p>
                ) : (
                  <>
                    <UploadIcon className="h-8 w-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-sm text-slate-400">Click to select an audio file</p>
                  </>
                )}
              </div>

              <div className="relative flex items-center gap-3 py-1">
                <div className="h-px flex-1 bg-slate-200" />
                <span className="text-xs font-medium uppercase tracking-wide text-slate-400">or</span>
                <div className="h-px flex-1 bg-slate-200" />
              </div>

              <div
                className={`rounded-lg border-2 p-6 text-center transition-colors ${
                  isRecording
                    ? 'border-red-300 bg-red-50/50'
                    : 'border-slate-200 bg-slate-50/50'
                }`}
              >
                {!browserRecordingSupported ? (
                  <p className="text-sm text-slate-500">
                    In-browser recording is not available here (try Chrome or Edge), or use file upload above.
                  </p>
                ) : isRecording ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-center gap-2 text-red-700">
                      <span className="relative flex h-2.5 w-2.5">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
                        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-600" />
                      </span>
                      <span className="text-sm font-semibold tabular-nums">
                        Recording {formatRecordTime(recordSeconds)}
                      </span>
                    </div>
                    <Button type="button" variant="danger" size="sm" onClick={stopRecording}>
                      Stop and save clip
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <MicIcon className="h-8 w-8 text-slate-400 mx-auto" />
                    <p className="text-sm text-slate-600">
                      Capture the lesson with your device microphone. When finished, the clip is attached like a file
                      upload.
                    </p>
                    <Button type="button" variant="secondary" size="sm" onClick={startRecording}>
                      Start recording
                    </Button>
                  </div>
                )}
              </div>

              {file && !isRecording && (
                <p className="text-xs text-slate-500">
                  Ready to send: {file.name} ({Math.max(1, Math.round(file.size / 1024))} KB)
                </p>
              )}

              <Button onClick={handleUpload} disabled={!file || isRecording} loading={uploading} size="sm">
                Upload recording
              </Button>
            </div>
          )}
        </CardBody>
      </Card>

      {/* Step 2: Generate lesson packet */}
      <Card className="mb-4">
        <CardHeader>
          <div className="flex items-center gap-2">
            <StepDot done={isReviewReady || packetStatus === 'ready'} number={2} />
            <h2 className="text-sm font-semibold text-slate-700">Generate lesson packet</h2>
          </div>
        </CardHeader>
        <CardBody>
          {packetStatus === 'processing' ? (
            <div className="flex items-center gap-3 text-sm text-blue-600">
              <Spinner size="sm" />
              AI is processing the recording… this may take a minute.
            </div>
          ) : isReviewReady ? (
            <div className="space-y-3">
              <p className="text-sm text-amber-600 font-medium flex items-center gap-2">
                <CheckIcon className="h-4 w-4" /> AI generation complete — review before sending to students
              </p>
              <Link to={`/teacher/packets/${packet.id}`}>
                <Button size="sm">Review & approve →</Button>
              </Link>
            </div>
          ) : packetStatus === 'ready' ? (
            <div className="space-y-3">
              <p className="text-sm text-green-600 font-medium flex items-center gap-2">
                <CheckIcon className="h-4 w-4" /> Lesson packet sent to students
              </p>
              <Link to={`/teacher/packets/${packet.id}`}>
                <Button variant="secondary" size="sm">View lesson packet →</Button>
              </Link>
            </div>
          ) : packetStatus === 'failed' ? (
            <div className="space-y-3">
              <p className="text-sm text-red-600">Processing failed. Please try again.</p>
              <Button onClick={handleProcess} loading={processing} size="sm">Retry</Button>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-slate-500">
                Once the recording is uploaded, click below to transcribe it and generate the AI summary and quiz.
              </p>
              <Button onClick={handleProcess} disabled={!hasRecording} loading={processing} size="sm">
                Generate transcript, summary & quiz
              </Button>
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  )
}

function StatusBadge({ status }) {
  const map = {
    pending:    { label: 'Pending',      variant: 'yellow' },
    processing: { label: 'Processing',   variant: 'blue'   },
    draft:      { label: 'Needs review', variant: 'yellow' },
    ready:      { label: 'Published',    variant: 'green'  },
    failed:     { label: 'Failed',       variant: 'red'    },
  }
  const { label, variant } = map[status] ?? map.pending
  return <Badge variant={variant}>{label}</Badge>
}

function StepDot({ number, done }) {
  return done ? (
    <span className="h-5 w-5 rounded-full bg-green-100 flex items-center justify-center">
      <CheckIcon className="h-3 w-3 text-green-600" />
    </span>
  ) : (
    <span className="h-5 w-5 rounded-full bg-navy-100 flex items-center justify-center text-xs font-bold text-navy-700">
      {number}
    </span>
  )
}

function CheckIcon({ className }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
    </svg>
  )
}

function UploadIcon({ className }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
    </svg>
  )
}

function MicIcon({ className }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={1.5}
        d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z"
      />
    </svg>
  )
}
