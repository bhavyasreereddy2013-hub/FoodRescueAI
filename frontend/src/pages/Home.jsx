import { useEffect, useState } from 'react';
import { ArrowDown, ArrowRight, Check, Clock3, HeartHandshake, MapPin, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiRequest, dashboardPath } from '../lib/api';
import { useAuth } from '../context/auth';
import heroImage from '../assets/hero.png';

const initialStats = {
  mealsDonated: null,
  donors: null,
  ngoPartners: null,
  completedDonations: null,
};

function Home() {
  const [stats, setStats] = useState(initialStats);
  const [statsError, setStatsError] = useState('');
  const { user } = useAuth();

  useEffect(() => {
    apiRequest('/api/public/stats')
      .then((result) => {
        setStats(result);
        setStatsError('');
      })
      .catch((requestError) => {
        setStats(initialStats);
        setStatsError(requestError.message);
      });
  }, []);

  const formatStat = (value) => value === null ? '—' : Number(value).toLocaleString();
  const joinLink = user ? dashboardPath(user.role) : '/register';

  return (
    <>
      <section className="hero-section" id="home">
        <div className="hero-copy">
          <div className="eyebrow"><span className="eyebrow-dot" /> GOOD FOOD. SHARED WITH PURPOSE.</div>
          <h1>Surplus food can become <span>someone’s next meal.</span></h1>
          <p className="hero-description">
            FoodRescue AI brings local food donors and trusted community organizations together.
            Share what you have; help it reach the people who need it.
          </p>
          <div className="hero-actions">
            <Link className="button button-primary button-large" to={joinLink}>
              {user ? 'Go to your dashboard' : 'Share surplus food'} <ArrowRight size={18} />
            </Link>
            <a className="text-link" href="#how">See how it works <ArrowDown size={16} /></a>
          </div>
          <div className="hero-values">
            <span><Check size={16} /> Local connections</span>
            <span><Check size={16} /> Less food waste</span>
            <span><Check size={16} /> More meals shared</span>
          </div>
        </div>
        <div className="hero-visual">
          <div className="hero-image-frame">
            <img src={heroImage} alt="Fresh food ready to be shared with the community" />
          </div>
          <div className="floating-note note-top"><span className="note-icon"><HeartHandshake size={18} /></span><span><b>Food finds a home</b><small>One local match at a time</small></span></div>
          <div className="floating-note note-bottom"><span className="note-icon warm"><Clock3 size={18} /></span><span><b>Rescue it while it’s fresh</b><small>Timely pickups, less waste</small></span></div>
          <span className="hero-decoration" aria-hidden="true">✳</span>
        </div>
      </section>

      <section className="impact-section" id="impact">
        <div className="impact-intro">
          <span className="section-kicker">OUR IMPACT</span>
          <h2>Small actions, <span>real change.</span></h2>
          <p>Every rescued meal starts with someone choosing to share.</p>
        </div>
        <div className="impact-stats" aria-live="polite">
          <div className="impact-stat"><strong>{formatStat(stats.mealsDonated)}</strong><span>Meals shared</span></div>
          <div className="impact-stat"><strong>{formatStat(stats.donors)}</strong><span>Food donors</span></div>
          <div className="impact-stat"><strong>{formatStat(stats.ngoPartners)}</strong><span>Community partners</span></div>
          <div className="impact-stat"><strong>{formatStat(stats.completedDonations)}</strong><span>Completed rescues</span></div>
        </div>
        <p className="impact-note" role={statsError ? 'status' : undefined}>
          {statsError || 'Live totals from completed donations. A dash means the API is not connected yet.'}
        </p>
      </section>

      <section className="mission-section" id="about">
        <div className="mission-visual">
          <div className="mission-image">
            <img src={heroImage} alt="A colorful table of fresh food" />
            <div className="mission-stamp"><Sparkles size={17} /><span>Good food<br />does good</span></div>
          </div>
        </div>
        <div className="mission-copy">
          <span className="section-kicker">WHY FOODRESCUE</span>
          <h2>We believe good food should never go to waste.</h2>
          <p>
            Restaurants, grocers, and households often have safe surplus food while community
            organizations are working hard to provide meals. We help both sides connect quickly,
            locally, and with care.
          </p>
          <div className="mission-points">
            <div><span className="point-icon"><MapPin size={18} /></span><span><b>Closer connections</b><small>Match donations with nearby organizations.</small></span></div>
            <div><span className="point-icon"><HeartHandshake size={18} /></span><span><b>Shared responsibility</b><small>Make food rescue simple for every partner.</small></span></div>
          </div>
          <Link className="text-link green-link" to={joinLink}>Be part of the change <ArrowRight size={16} /></Link>
        </div>
      </section>

      <section className="how-section" id="how">
        <div className="section-heading">
          <span className="section-kicker">A SIMPLE WAY TO MAKE A DIFFERENCE</span>
          <h2>From surplus to shared.</h2>
          <p>Three thoughtful steps help good food reach a good place.</p>
        </div>
        <div className="steps-grid">
          <article className="step-card">
            <span className="step-number">01</span>
            <div className="step-icon"><span>🥬</span></div>
            <h3>List your surplus</h3>
            <p>Donors add the food, quantity, pickup details, and the time it needs to be collected.</p>
          </article>
          <article className="step-card">
            <span className="step-number">02</span>
            <div className="step-icon"><span>✨</span></div>
            <h3>Find a local match</h3>
            <p>Rule-based recommendations consider distance, serving quantity, NGO capacity, food category, and freshness.</p>
          </article>
          <article className="step-card">
            <span className="step-number">03</span>
            <div className="step-icon"><span>🤝</span></div>
            <h3>Rescue and share</h3>
            <p>An organization accepts the donation, coordinates pickup, and tracks it through delivery.</p>
          </article>
        </div>
        <div className="steps-cta">
          <p>Ready to make your first connection?</p>
          <Link className="button button-primary" to={joinLink}>{user ? 'Open your dashboard' : 'Join FoodRescue AI'} <ArrowRight size={17} /></Link>
        </div>
      </section>
    </>
  );
}

export default Home;
