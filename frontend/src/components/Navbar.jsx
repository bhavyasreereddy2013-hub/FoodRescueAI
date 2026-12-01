import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { HeartHandshake, Menu, X } from 'lucide-react';
import { useAuth } from '../context/auth';
import { dashboardPath } from '../lib/api';

function Navbar() {
  const { user, signOut } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const navigate = useNavigate();

  const closeMenu = () => setMenuOpen(false);
  const handleSignOut = () => {
    signOut();
    closeMenu();
    navigate('/');
  };

  return (
    <header className="site-header">
      <nav className="navbar" aria-label="Main navigation">
        <Link className="brand" to="/" onClick={closeMenu}>
          <span className="brand-mark"><HeartHandshake size={21} /></span>
          <span>FoodRescue <b>AI</b></span>
        </Link>

        <button
          className="mobile-menu-toggle"
          type="button"
          aria-label={menuOpen ? 'Close menu' : 'Open menu'}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(!menuOpen)}
        >
          {menuOpen ? <X size={21} /> : <Menu size={21} />}
        </button>

        <div className={menuOpen ? 'nav-content open' : 'nav-content'}>
          <div className="nav-links">
            <Link to="/" onClick={closeMenu}>Home</Link>
            <a href="/#about" onClick={closeMenu}>Our mission</a>
            <a href="/#how" onClick={closeMenu}>How it works</a>
            <a href="/#impact" onClick={closeMenu}>Our impact</a>
          </div>
          <div className="nav-actions">
            {user ? (
              <>
                <Link className="nav-dashboard-link" to={dashboardPath(user.role)} onClick={closeMenu}>
                  Dashboard
                </Link>
                <button className="button button-outline nav-account" type="button" onClick={handleSignOut}>
                  Sign out
                </button>
              </>
            ) : (
              <>
                <Link className="nav-login" to="/login" onClick={closeMenu}>Sign in</Link>
                <Link className="button button-primary nav-join" to="/register" onClick={closeMenu}>Join the community</Link>
              </>
            )}
          </div>
        </div>
      </nav>
    </header>
  );
}

export default Navbar;
