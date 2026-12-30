import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { authService } from '../services/authService';
import { useTheme } from '../context/ThemeContext';
import SentinelLogo, { SentinelWordmark } from './SentinelLogo';

export default function Navbar() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = authService.getCurrentUser();
  const isAuth = authService.isAuthenticated();
  const [scrolled, setScrolled] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const dropdownRef = useRef(null);

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 8);
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { setMobileOpen(false); setDropdownOpen(false); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    setMobileOpen(false);
    setDropdownOpen(false);
  }, [location.pathname]);

  const handleLogout = async () => {
    await authService.logout();
    navigate('/login');
  };

  const handleSwitchAccount = async () => {
    await authService.logout();
    navigate('/login');
  };

  // Back: the previous page, or Home when Sentinel was opened directly on this page
  const handleBack = () => {
    setMobileOpen(false);
    if (location.key !== 'default') navigate(-1);
    else navigate('/');
  };

  const getInitials = (name) => {
    if (!name) return '?';
    return name
      .split(' ')
      .map((n) => n[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);
  };

  // Enterprise lives in the ☰ menu, so it is not repeated here
  const primaryLinks = [
    { to: '/', label: 'Home' },
    { to: '/deepfake', label: 'Deepfake' },
    { to: '/voice', label: 'Voice' },
    { to: '/phishing', label: 'Phishing' },
    { to: '/url', label: 'URL Scanner' },
    { to: '/convert', label: 'File Converter' },
  ];

  const isActive = (path) => location.pathname === path;
  const isAdmin = user?.role === 'admin';

  return (
    <>
    <nav className={`sn-nav${scrolled ? ' is-scrolled' : ''}`}>
      {/* Brand row: shown at the top of the page, folds away once you scroll */}
      <div className="sn-brandrow">
        <div className="sn-brandrow-inner">
          <Link to="/" className="sn-brand">
            <SentinelLogo size={46} />
            <SentinelWordmark size={19} subtitle="Forensic AI · UAE-ready" />
          </Link>
          <span className="sn-tagline desktop-only">Deepfake · Voice clone · Phishing · URL threat detection</span>
        </div>
      </div>

      <div className="sn-pill">
        {/* Small logo inside the pill: appears once the brand row has folded away */}
        <Link to="/" className="sn-minilogo" aria-label="Sentinel AI home" tabIndex={scrolled ? 0 : -1}>
          <SentinelLogo size={36} />
        </Link>

        {/* Menu button (opens the full menu: links, admin, back) */}
        <button
          type="button"
          className={`sn-burger${mobileOpen ? ' open' : ''}`}
          aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
          onClick={() => setMobileOpen(!mobileOpen)}
        >
          <span />
          <span />
          <span />
        </button>

        {/* Desktop Links */}
        <div className="desktop-nav-links sn-links">
          {primaryLinks.map((link) => (
            <Link key={link.to} to={link.to} className={`sn-link${isActive(link.to) ? ' active' : ''}`}>
              {link.label}
              <span className="nav-underline" />
            </Link>
          ))}
        </div>

        {/* Right Side Actions */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginLeft: 'auto' }}>

          <ThemeButton />

          {/* User Auth */}
          {isAuth ? (
            <div style={{ position: 'relative' }} ref={dropdownRef}>
              <button
                type="button"
                onClick={() => setDropdownOpen(!dropdownOpen)}
                aria-label="Account menu"
                aria-expanded={dropdownOpen}
                className="sn-chip"
                style={{ padding: '6px 14px 6px 6px' }}
              >
                <div
                  style={{
                    width: '28px',
                    height: '28px',
                    borderRadius: '50%',
                    background: 'linear-gradient(135deg, var(--accent), var(--accent-hover))',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#fff',
                    fontSize: '11px',
                    fontWeight: 700,
                  }}
                >
                  {getInitials(user?.name)}
                </div>
                <span
                  className="desktop-only"
                  style={{
                    color: 'var(--text-primary)',
                    fontSize: '13px',
                    fontWeight: 500,
                    maxWidth: '80px',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {user?.name?.split(' ')[0]}
                </span>
                <span className={`sn-acct-chevron${dropdownOpen ? ' open' : ''}`}><MenuIcon name="chevron" size={16} /></span>
              </button>

              {dropdownOpen && (
                <div className="sn-acct">
                  <div className="sn-acct-head">
                    <span className="sn-acct-avatar">{getInitials(user?.name)}</span>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="sn-acct-name">
                        <span>{user?.name}</span>
                        {user?.role && <span className="sn-acct-role">{user.role}</span>}
                      </div>
                      <div className="sn-acct-email" title={user?.email}>{user?.email}</div>
                    </div>
                  </div>

                  <div className="sn-acct-group">
                    {isAdmin && <DropdownItem to="/admin" icon="admin" label="Admin dashboard" active={isActive('/admin')} />}
                    <DropdownItem to="/history" icon="history" label="Case history" active={isActive('/history')} />
                    <DropdownItem to="/settings" icon="settings" label="Settings" active={isActive('/settings')} />
                    <DropdownItem to="/about" icon="info" label="About" active={isActive('/about')} />
                  </div>

                  <div className="sn-acct-group">
                    <button type="button" className="sn-acct-item" onClick={handleSwitchAccount}>
                      <MenuIcon name="switch" /> Switch account
                    </button>
                    <button type="button" className="sn-acct-item danger" onClick={handleLogout}>
                      <MenuIcon name="logout" /> Log out
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="sn-auth" style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <Link to="/login" className="sn-chip">
                Login
                <UserIcon />
              </Link>
              <Link to="/register" className="sn-signup" style={{ textDecoration: 'none' }}>
                <button className="btn-primary sn-cta">Sign Up</button>
              </Link>
            </div>
          )}

        </div>
      </div>

      {/* Full menu (☰): organised into groups, like a portal menu */}
      {mobileOpen && (
        <>
          <div className="sn-menu-backdrop" onClick={() => setMobileOpen(false)} />
          <div className="sn-menu" role="menu">
            <div className="sn-menu-col sn-menu-tools">
              <div className="sn-menu-title">Detection tools</div>
              <div className="sn-tool-grid">
                {MENU_TOOLS.map((t) => (
                  <Link key={t.to} to={t.to} className={`sn-tool${isActive(t.to) ? ' active' : ''}`}>
                    <span className="sn-tool-icon"><MenuIcon name={t.icon} /></span>
                    <span>
                      <span className="sn-tool-name">{t.label}</span>
                      <span className="sn-tool-desc">{t.desc}</span>
                    </span>
                  </Link>
                ))}
              </div>
            </div>

            <div className="sn-menu-col">
              <div className="sn-menu-title">{isAuth ? 'Workspace' : 'Account'}</div>
              {isAuth ? (
                <>
                  <Link to="/history" className="sn-menu-link"><MenuIcon name="history" /> Case history</Link>
                  <Link to="/settings" className="sn-menu-link"><MenuIcon name="settings" /> Settings</Link>
                  {isAdmin && (
                    <Link to="/admin" className="sn-menu-link accent"><MenuIcon name="admin" /> Admin dashboard</Link>
                  )}
                </>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '4px' }}>
                  <Link to="/login" className="sn-chip" style={{ justifyContent: 'center' }}>Login <UserIcon /></Link>
                  <Link to="/register" style={{ textDecoration: 'none' }}>
                    <button className="btn-primary sn-cta" style={{ width: '100%' }}>Sign Up</button>
                  </Link>
                </div>
              )}
            </div>

            <div className="sn-menu-col">
              <div className="sn-menu-title">Sentinel AI</div>
              <Link to="/" className="sn-menu-link"><MenuIcon name="home" /> Home</Link>
              <Link to="/about" className="sn-menu-link"><MenuIcon name="info" /> About</Link>
              <Link to="/enterprise" className="sn-menu-link"><MenuIcon name="building" /> Enterprise</Link>
              <div className="sn-menu-foot">
                <button type="button" className="sn-menu-back" onClick={handleBack}>
                  <MenuIcon name="back" size={16} /> Back
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      <style>{`
        @keyframes dropdownFade {
          from { opacity: 0; transform: translateY(-8px); }
          to { opacity: 1; transform: translateY(0); }
        }
        
        /* Header floats over the page (fixed); the spacer keeps page content in place,
           so nothing jumps when the brand row folds away on scroll. */
        .sn-nav { position: fixed; top: 0; left: 0; right: 0; z-index: 100; padding: 0 20px; }
        .sn-spacer { height: 136px; }
        .sn-brandrow {
          max-height: 66px; opacity: 1; overflow: hidden;
          transition: max-height 0.5s ease-in-out, opacity 0.35s ease-in-out;
        }
        .sn-nav.is-scrolled .sn-brandrow { max-height: 0; opacity: 0; }
        .sn-brandrow-inner {
          max-width: 1320px; margin: 0 auto; height: 66px; padding: 0 18px;
          display: flex; align-items: center; justify-content: space-between; gap: 16px;
        }
        .sn-brand { display: flex; align-items: center; gap: 12px; text-decoration: none; color: var(--text-primary); }
        .sn-brand-name { display: block; font-size: 20px; font-weight: 700; letter-spacing: -0.02em; line-height: 1.1; }
        .sn-brand-sub { display: block; font-size: 11px; font-weight: 600; letter-spacing: 1.2px; text-transform: uppercase; color: var(--text-muted); margin-top: 3px; }
        .sn-tagline { font-size: 13px; color: var(--text-secondary); letter-spacing: 0.2px; }
        .sn-mark {
          width: 32px; height: 32px; border-radius: 9px; flex-shrink: 0;
          background: linear-gradient(135deg, var(--accent), var(--accent-hover));
          display: inline-flex; align-items: center; justify-content: center;
          font-size: 16px; box-shadow: 0 4px 12px var(--shadow-glow);
        }
        .sn-mark-lg { width: 42px; height: 42px; border-radius: 12px; font-size: 21px; }
        .sn-minilogo {
          display: inline-flex; align-items: center; text-decoration: none;
          max-width: 0; opacity: 0; margin-right: -14px; overflow: hidden;
          transition: max-width 0.5s ease-in-out, opacity 0.4s ease-in-out, margin 0.5s ease-in-out;
        }
        .sn-nav.is-scrolled .sn-minilogo { max-width: 40px; opacity: 1; margin-right: 0; }
        .sn-nav .sn-pill { margin-top: 0; transition: background 0.4s ease, border-color 0.4s ease, box-shadow 0.4s ease, margin 0.5s ease-in-out; }
        .sn-nav.is-scrolled .sn-pill { margin-top: 12px; }
        .sn-pill {
          max-width: 1320px; margin: 0 auto; height: 56px; padding: 0 10px 0 18px;
          display: flex; align-items: center; gap: 14px;
          border-radius: 9999px; border: 1px solid transparent; background: transparent;
          transition: background 0.3s ease, border-color 0.3s ease, box-shadow 0.3s ease;
        }
        .sn-nav.is-scrolled .sn-pill {
          background: var(--navbar-bg);
          backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px);
          border-color: var(--border);
          box-shadow: 0 8px 30px rgba(0, 0, 0, 0.12);
        }
        .light .sn-nav.is-scrolled .sn-pill {
          background: rgba(255, 255, 255, 0.86);
          border-color: rgba(255, 255, 255, 0.1);
        }

        .sn-burger {
          width: 40px; height: 40px; flex-shrink: 0; border: none; background: transparent;
          border-radius: 9999px; cursor: pointer;
          display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px;
        }
        .sn-burger:hover { background: rgba(127, 127, 127, 0.12); }
        .sn-burger span {
          display: block; width: 18px; height: 2px; background: var(--text-primary);
          transition: transform 0.3s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.3s ease;
        }
        .sn-burger.open span:nth-child(1) { transform: translateY(6px) rotate(45deg); }
        .sn-burger.open span:nth-child(2) { opacity: 0; }
        .sn-burger.open span:nth-child(3) { transform: translateY(-6px) rotate(-45deg); }

        .sn-links { display: flex; align-self: stretch; align-items: stretch; flex: 1; justify-content: center; }
        .sn-link {
          position: relative; display: flex; align-items: center; padding: 0 16px;
          font-size: 16px; font-weight: 400; color: var(--text-primary);
          text-decoration: none; white-space: nowrap;
          transition: color 0.5s cubic-bezier(0.4, 0, 0.2, 1);
        }
        .sn-link:hover { color: var(--accent); }
        .sn-link.active { font-weight: 500; }
        .nav-underline {
          position: absolute; left: 16px; right: 16px; bottom: -1px;
          height: 4px; border-radius: 4px 4px 0 0; background: var(--accent);
          transform: scaleX(0); transition: transform 0.5s cubic-bezier(0.4, 0, 0.2, 1);
        }
        .sn-link.active .nav-underline { transform: scaleX(1); }

        .sn-chip {
          height: 40px; padding: 8px 16px; border-radius: 9999px; border: none;
          background: rgba(255, 255, 255, 0.08); color: var(--text-primary);
          font-size: 14px; font-weight: 500; font-family: inherit;
          display: inline-flex; align-items: center; gap: 8px;
          text-decoration: none; cursor: pointer; white-space: nowrap;
          transition: background 0.2s ease-in-out;
        }
        .sn-chip:hover { background: rgba(255, 255, 255, 0.14); }
        .light .sn-chip { background: rgba(0, 0, 0, 0.05); }
        .light .sn-chip:hover { background: rgba(0, 0, 0, 0.09); }
        .sn-cta { height: 40px; padding: 0 20px !important; border-radius: 9999px !important; font-size: 14px !important; }

        /* account menu (top right) */
        .sn-acct {
          position: absolute; top: calc(100% + 10px); right: 0; z-index: 200; width: 288px;
          background: var(--bg-elevated); border: 1px solid var(--border); border-radius: 14px;
          box-shadow: 0 16px 44px rgba(0, 0, 0, 0.22); overflow: hidden;
          animation: dropdownFade 0.15s ease;
        }
        .sn-acct-head { display: flex; align-items: center; gap: 12px; padding: 16px; }
        .sn-acct-avatar {
          width: 40px; height: 40px; border-radius: 50%; flex-shrink: 0;
          background: linear-gradient(135deg, var(--accent), var(--accent-hover)); color: #fff;
          display: inline-flex; align-items: center; justify-content: center; font-size: 14px; font-weight: 700;
        }
        .sn-acct-name { display: flex; align-items: center; gap: 8px; color: var(--text-primary); font-size: 14.5px; font-weight: 600; }
        .sn-acct-name > span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .sn-acct-role {
          flex-shrink: 0; padding: 1px 8px; border-radius: 9999px; border: 1px solid var(--border);
          color: var(--text-secondary); font-size: 11px; font-weight: 600; text-transform: capitalize;
        }
        .sn-acct-email { margin-top: 2px; color: var(--text-secondary); font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .sn-acct-group { padding: 6px; border-top: 1px solid var(--border); }
        .sn-acct-item {
          display: flex; align-items: center; gap: 12px; width: 100%; padding: 10px; border: none; border-radius: 8px;
          background: transparent; color: var(--text-primary); font-family: inherit; font-size: 14px; font-weight: 500; line-height: 20px;
          text-align: left; text-decoration: none; cursor: pointer; transition: background 0.15s ease, color 0.15s ease;
        }
        .sn-acct-item svg { flex-shrink: 0; color: var(--text-secondary); }
        .sn-acct-item:hover, .sn-acct-item:focus-visible { background: rgba(127, 127, 127, 0.12); }
        .sn-acct-item.active { background: var(--accent-subtle); color: var(--accent); }
        .sn-acct-item.active svg { color: var(--accent); }
        .sn-acct-item.danger:hover, .sn-acct-item.danger:focus-visible { background: rgba(220, 38, 38, 0.1); color: var(--danger, #dc2626); }
        .sn-acct-item.danger:hover svg, .sn-acct-item.danger:focus-visible svg { color: inherit; }
        .sn-acct-chevron { display: inline-flex; color: var(--text-secondary); transition: transform 0.2s ease; }
        .sn-acct-chevron.open { transform: rotate(180deg); }

        .sn-menu-backdrop { position: fixed; inset: 0; z-index: -1; background: rgba(15, 23, 42, 0.18); }
        .sn-menu {
          max-width: 1100px; margin: 10px auto 0; padding: 26px 28px;
          display: grid; grid-template-columns: 1.7fr 1fr 1fr; gap: 28px;
          border-radius: 24px; border: 1px solid var(--border);
          background: var(--navbar-bg); backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px);
          box-shadow: 0 18px 50px rgba(0, 0, 0, 0.18);
          max-height: calc(100vh - 110px); overflow-y: auto;
          animation: snMenuIn 0.22s ease;
        }
        @keyframes snMenuIn { from { transform: translateY(-8px); } to { transform: translateY(0); } }
        .dark .sn-menu { background: rgba(10, 14, 26, 0.97); }
        .dark .sn-menu-backdrop { background: rgba(0, 0, 0, 0.45); }
        .light .sn-menu { background: rgba(255, 255, 255, 0.97); }
        .sn-menu-title {
          font-size: 11px; font-weight: 700; letter-spacing: 1.4px; text-transform: uppercase;
          color: var(--text-muted); margin-bottom: 12px;
        }
        .sn-menu-col + .sn-menu-col { border-left: 1px solid var(--border); padding-left: 26px; }
        .sn-tool-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
        .sn-tool {
          display: flex; gap: 12px; align-items: flex-start; padding: 12px; border-radius: 14px;
          text-decoration: none; border: 1px solid transparent; transition: background 0.2s ease, border-color 0.2s ease;
        }
        .sn-tool:hover { background: var(--accent-subtle); border-color: var(--border); }
        .sn-tool.active { border-color: var(--accent); }
        .sn-tool-icon {
          width: 38px; height: 38px; border-radius: 11px; flex-shrink: 0;
          background: var(--accent-subtle); color: var(--accent);
          display: inline-flex; align-items: center; justify-content: center;
        }
        .sn-tool-name { display: block; color: var(--text-primary); font-size: 14.5px; font-weight: 600; }
        .sn-tool-desc { display: block; color: var(--text-secondary); font-size: 12.5px; margin-top: 2px; line-height: 1.4; }
        .sn-menu-link {
          display: flex; align-items: center; gap: 10px; padding: 9px 10px; border-radius: 10px;
          color: var(--text-primary); font-size: 14.5px; text-decoration: none; transition: background 0.2s ease, color 0.2s ease;
        }
        .sn-menu-link svg { color: var(--text-muted); transition: color 0.2s ease; }
        .sn-menu-link:hover { background: var(--accent-subtle); color: var(--accent); }
        .sn-menu-link:hover svg, .sn-menu-link.accent, .sn-menu-link.accent svg { color: var(--accent); }
        .sn-menu-link.accent { font-weight: 600; }
        .sn-menu-foot { margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--border); }
        .sn-menu-back {
          display: inline-flex; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 40px;
          border-radius: 10px; border: 1px solid var(--border); background: transparent; color: var(--text-primary);
          font-family: inherit; font-size: 14px; font-weight: 500; cursor: pointer;
          transition: background 0.2s ease, border-color 0.2s ease, color 0.2s ease;
        }
        .sn-menu-back:hover { background: var(--accent-subtle); border-color: var(--accent); color: var(--accent); }
        .sn-theme-btn {
          width: 40px; height: 40px; flex-shrink: 0; padding: 0;
          display: inline-flex; align-items: center; justify-content: center;
          border-radius: 50%; border: 1px solid var(--border); background: transparent; color: var(--text-primary);
          cursor: pointer; transition: background 0.2s ease, border-color 0.2s ease, color 0.2s ease;
        }
        .sn-theme-btn:hover { background: var(--accent-subtle); border-color: var(--accent); color: var(--accent); }
        .sn-theme-btn:focus-visible, .sn-menu-back:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
        @keyframes snFade { from { opacity: 0; } to { opacity: 1; } }
        @media (max-width: 900px) {
          .sn-menu { grid-template-columns: 1fr; gap: 18px; padding: 20px; }
          .sn-menu-col + .sn-menu-col { border-left: none; padding-left: 0; border-top: 1px solid var(--border); padding-top: 16px; }
        }
        @media (max-width: 520px) { .sn-tool-grid { grid-template-columns: 1fr; } }

        @media (max-width: 1200px) {
          .sn-nav { padding: 0 12px; }
          .sn-pill { gap: 8px; padding: 0 8px 0 14px; }
          .sn-link { padding: 0 8px; font-size: 15px; }
          .nav-underline { left: 8px; right: 8px; }
          .sn-chip { padding: 8px 12px; }
          .sn-cta { padding: 0 16px !important; }
        }

        /* narrower screens (incl. laptops with 125-150% Windows scaling): keep the links, just smaller */
        @media (max-width: 1000px) {
          .sn-link { padding: 0 6px; font-size: 14px; }
          .nav-underline { left: 6px; right: 6px; }
        }
        @media (max-width: 900px) {
          .sn-spacer { height: 128px; }
          .desktop-only { display: none !important; }
        }
        /* phones: links move into the ☰ menu; Login stays visible */
        @media (max-width: 720px) {
          .desktop-nav-links { display: none !important; }
        }
        @media (max-width: 480px) {
          .sn-signup { display: none !important; }
        }
      `}</style>
    </nav>
    <div className="sn-spacer" aria-hidden="true" />
    </>
  );
}

// Small round button that switches between Light and Dark (shows the theme you'd switch to)
function ThemeButton() {
  const { theme, toggleTheme } = useTheme();
  const label = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
  return (
    <button type="button" className="sn-theme-btn" onClick={toggleTheme} aria-label={label} title={label}>
      <MenuIcon name={theme === 'dark' ? 'sun' : 'moon'} size={17} />
    </button>
  );
}

function DropdownItem({ to, icon, label, active }) {
  return (
    <Link to={to} className={`sn-acct-item${active ? ' active' : ''}`}>
      <MenuIcon name={icon} /> {label}
    </Link>
  );
}

function UserIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="12" cy="12" r="9.5" />
      <circle cx="12" cy="10" r="3" />
      <path d="M6.5 18.5c1.3-2.2 3.2-3.3 5.5-3.3s4.2 1.1 5.5 3.3" />
    </svg>
  );
}

const MENU_TOOLS = [
  { to: '/deepfake', label: 'Deepfake detection', desc: 'Images and videos: face swaps, AI-generated media', icon: 'face' },
  { to: '/voice', label: 'Voice clone detection', desc: 'Audio: AI-synthesised and cloned voices', icon: 'mic' },
  { to: '/phishing', label: 'Phishing email scanner', desc: 'Emails: social engineering, bad links', icon: 'mail' },
  { to: '/url', label: 'URL threat scanner', desc: 'Links: phishing and malicious websites', icon: 'link' },
  { to: '/convert', label: 'File converter', desc: 'Any photo, video, audio or email: ready to scan', icon: 'convert' },
];

function MenuIcon({ name, size = 18 }) {
  const paths = {
    face: <><circle cx="12" cy="10" r="4" /><path d="M4.5 20c1.6-3 4.3-4.5 7.5-4.5s5.9 1.5 7.5 4.5" /><path d="M3 7V4.5A1.5 1.5 0 0 1 4.5 3H7M17 3h2.5A1.5 1.5 0 0 1 21 4.5V7" /></>,
    mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></>,
    mail: <><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="m3.5 7 8.5 6 8.5-6" /></>,
    link: <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></>,
    history: <><path d="M3.5 12a8.5 8.5 0 1 0 2.5-6" /><path d="M3 4v4h4M12 8v4.5l3 2" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>,
    admin: <><path d="M12 3 4.5 6v5.5c0 4.6 3.1 8 7.5 9.5 4.4-1.5 7.5-4.9 7.5-9.5V6z" /><path d="m9 12 2 2 4-4" /></>,
    home: <><path d="M4 11.5 12 4l8 7.5" /><path d="M6 10v10h12V10" /></>,
    info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></>,
    convert: <><path d="M4 8h13l-3.5-3.5M20 16H7l3.5 3.5" /></>,
    back: <path d="M19 12H5M11 18l-6-6 6-6" />,
    sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4" /></>,
    moon: <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" />,
    switch: <><path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5" /></>,
    logout: <><path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4" /><path d="M15 8l4 4-4 4M19 12H9" /></>,
    chevron: <path d="m6 9 6 6 6-6" />,
    building: <><rect x="5" y="3" width="14" height="18" rx="1.5" /><path d="M9 7h2M13 7h2M9 11h2M13 11h2M10 21v-4h4v4" /></>,
  };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}
