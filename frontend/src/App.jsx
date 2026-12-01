
import { Navigate, Route, Routes } from 'react-router-dom';

import './App.css';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import ProtectedRoute from './components/ProtectedRoute';

import Home from './pages/Home';
import Login from './pages/Login';
import Register from './pages/Register';
import DonorDashboard from './pages/DonorDashboard';
import NGODashboard from './pages/NGODashboard';
import AdminDashboard from './pages/AdminDashboard';
import { useAuth } from './context/auth';
import { dashboardPath } from './lib/api';

function App() {
  const { user } = useAuth();

  return (
    <div className="app-shell">
      <Navbar />
      <main>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route
            path="/donor-dashboard"
            element={<ProtectedRoute roles={['donor']}><DonorDashboard /></ProtectedRoute>}
          />
          <Route
            path="/ngo-dashboard"
            element={<ProtectedRoute roles={['ngo']}><NGODashboard /></ProtectedRoute>}
          />
          <Route
            path="/admin-dashboard"
            element={<ProtectedRoute roles={['admin']}><AdminDashboard /></ProtectedRoute>}
          />
          <Route path="*" element={<Navigate to={user ? dashboardPath(user.role) : '/'} replace />} />
        </Routes>
      </main>
      <Footer />
    </div>
  );
}

export default App;
