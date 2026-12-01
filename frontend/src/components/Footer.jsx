import { Link } from 'react-router-dom';
import { HeartHandshake, Mail } from 'lucide-react';

function Footer() {
  return (
    <footer className="site-footer">
      <div className="footer-main">
        <div className="footer-brand">
          <Link className="brand footer-logo" to="/">
            <span className="brand-mark"><HeartHandshake size={21} /></span>
            <span>FoodRescue <b>AI</b></span>
          </Link>
          <p>Good food belongs on a plate, not in a landfill. We make it easier for every meal to find its way to someone who needs it.</p>
        </div>
        <div className="footer-column">
          <h2>Explore</h2>
          <Link to="/">Home</Link>
          <a href="/#about">Our mission</a>
          <a href="/#how">How it works</a>
          <a href="/#impact">Our impact</a>
        </div>
        <div className="footer-column">
          <h2>Get involved</h2>
          <Link to="/register">Become a food donor</Link>
          <Link to="/register">Join as an NGO</Link>
          <Link to="/login">Sign in</Link>
        </div>
        <div className="footer-column footer-contact">
          <h2>Say hello</h2>
          <a href="mailto:support@foodrescueai.org"><Mail size={16} /> support@foodrescueai.org</a>
          <span><HeartHandshake size={16} /> Building a kinder food system</span>
        </div>
      </div>
      <div className="footer-bottom">
        <span>© 2026 FoodRescue AI</span>
        <span>Made for people, powered by community.</span>
      </div>
    </footer>
  );
}

export default Footer;
