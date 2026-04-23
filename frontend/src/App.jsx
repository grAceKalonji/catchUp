import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './contexts/AuthContext'
import ProtectedRoute from './components/ProtectedRoute'
import Layout from './components/Layout'
import Spinner from './components/ui/Spinner'
import DevRoleSwitcher from './components/DevRoleSwitcher'

import Login from './pages/Login'

import TeacherDashboard from './pages/teacher/TeacherDashboard'
import NewClass from './pages/teacher/NewClass'
import ClassDetail from './pages/teacher/ClassDetail'
import NewSession from './pages/teacher/NewSession'
import SessionManager from './pages/teacher/SessionManager'
import LessonPacketReview from './pages/teacher/LessonPacketReview'

import StudentDashboard from './pages/student/StudentDashboard'
import LessonPacketView from './pages/student/LessonPacketView'
import QuizPage from './pages/student/QuizPage'

function RoleRedirect() {
  const { profile, loading } = useAuth()
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <Spinner size="lg" />
      </div>
    )
  }
  if (!profile) return <Navigate to="/login" replace />
  return <Navigate to={profile.role === 'teacher' ? '/teacher' : '/student'} replace />
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <DevRoleSwitcher />
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/" element={<RoleRedirect />} />

          {/* Teacher routes */}
          <Route
            path="/teacher"
            element={<ProtectedRoute role="teacher"><Layout /></ProtectedRoute>}
          >
            <Route index element={<TeacherDashboard />} />
            <Route path="classes/new" element={<NewClass />} />
            <Route path="classes/:classId" element={<ClassDetail />} />
            <Route path="classes/:classId/sessions/new" element={<NewSession />} />
            <Route path="sessions/:sessionId" element={<SessionManager />} />
            <Route path="packets/:packetId" element={<LessonPacketReview />} />
          </Route>

          {/* Student routes */}
          <Route
            path="/student"
            element={<ProtectedRoute role="student"><Layout /></ProtectedRoute>}
          >
            <Route index element={<StudentDashboard />} />
            <Route path="packets/:packetId" element={<LessonPacketView />} />
            <Route path="quiz/:quizId" element={<QuizPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}
