import React, { useEffect, useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToast } from './Toast';
import LineIcon from './LineIcon';

const COMMANDS = [
  { id: 'img',      label: 'Scan Image',        icon: 'image', keys: 'G D', action: '/deepfake', keywords: 'image deepfake photo picture' },
  { id: 'vid',      label: 'Scan Video',        icon: 'video', keys: 'G V', action: '/deepfake', keywords: 'video deepfake clip mp4' },
  { id: 'voice',    label: 'Voice Clone Scan',  icon: 'mic', keys: 'G A', action: '/voice',   keywords: 'voice audio clone speech' },
  { id: 'url',      label: 'Scan URL',          icon: 'link', keys: 'G U', action: '/url',     keywords: 'url link phishing site' },
  { id: 'email',    label: 'Analyze Email',     icon: 'mail', keys: 'G E', action: '/phishing',keywords: 'email phishing message' },
  { id: 'history',  label: 'View Case History', icon: 'list', keys: 'G H', action: '/history', keywords: 'history cases scans' },
  { id: 'settings', label: 'Settings',          icon: 'gear', keys: 'G S', action: '/settings',keywords: 'settings preferences' },
  { id: 'about',    label: 'About',             icon: 'info', keys: 'G I', action: '/about',   keywords: 'about info help' },
  { id: 'admin',    label: 'Admin Dashboard',   icon: 'shield', keys: '',    action: '/admin',   keywords: 'admin users management' },
  { id: 'theme-o',  label: 'Theme: Dark',   icon: 'moon', keys: '',    theme: 'dark',  keywords: 'theme dark obsidian' },
  { id: 'theme-l',  label: 'Theme: Light',      icon: 'sun', keys: '',    theme: 'light', keywords: 'theme light pearl white' },
  { id: 'logout',   label: 'Logout',            icon: 'logout', keys: '',    action: '__logout__', keywords: 'logout sign out exit' },
];

/**
 * Applies a theme without needing to import ThemeContext.
 * Matches the same mechanism your ThemeContext uses:
 *  - set document.documentElement.className
 *  - persist to localStorage
 *  - dispatch a custom event so ThemeContext (if listening) stays in sync
 */
function applyTheme(themeKey) {
  document.documentElement.className = themeKey;
  try { localStorage.setItem('theme', themeKey); } catch (_) {}
  window.dispatchEvent(new CustomEvent('sentinel:theme-change', { detail: themeKey }));
}

export default function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const inputRef = useRef(null);
  const navigate = useNavigate();
  const toast = useToast();

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((v) => !v);
        setQuery('');
        setSelected(0);
      }
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 50);
  }, [open]);

  const filtered = COMMANDS.filter((c) =>
    !query ||
    c.label.toLowerCase().includes(query.toLowerCase()) ||
    c.keywords.toLowerCase().includes(query.toLowerCase())
  );

  const runCommand = (cmd) => {
    if (cmd.theme) {
      applyTheme(cmd.theme);
      if (toast) toast(`Theme: ${cmd.label.split(': ')[1]}`, 'success');
    } else if (cmd.action === '__logout__') {
      localStorage.removeItem('token');
      if (toast) toast('Logged out', 'success');
      navigate('/login');
    } else if (cmd.action) {
      navigate(cmd.action);
      if (toast) toast(`Opened ${cmd.label}`, 'info', 1800);
    }
    setOpen(false);
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSelected((s) => Math.min(s + 1, filtered.length - 1)); }
    if (e.key === 'ArrowUp')   { e.preventDefault(); setSelected((s) => Math.max(s - 1, 0)); }
    if (e.key === 'Enter' && filtered[selected]) { runCommand(filtered[selected]); }
  };

  if (!open) return null;

  return (
    <>
      <div
        onClick={() => setOpen(false)}
        style={{
          position: 'fixed', inset: 0, zIndex: 9998,
          background: 'rgba(0,0,0,0.55)',
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
          animation: 'fadeIn 0.15s ease',
        }}
      />
      <div style={{
        position: 'fixed', top: '18vh', left: '50%', transform: 'translateX(-50%)',
        width: 'min(560px, 92vw)', zIndex: 9999,
        background: 'var(--bg-dropdown)',
        border: '1px solid var(--glass-border-hi)',
        borderRadius: '16px',
        boxShadow: '0 24px 80px rgba(0,0,0,0.5), 0 0 60px var(--accent-glow)',
        backdropFilter: 'blur(32px)',
        overflow: 'hidden',
        animation: 'paletteIn 0.2s cubic-bezier(0.22,1,0.36,1)',
      }}>
        <div style={{
          padding: '14px 18px',
          borderBottom: '1px solid var(--border)',
          display: 'flex', alignItems: 'center', gap: '10px',
        }}>
          <span style={{ color: 'var(--accent)', fontSize: '14px' }}>⌘</span>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => { setQuery(e.target.value); setSelected(0); }}
            onKeyDown={onKeyDown}
            placeholder="Search actions, pages, themes…"
            style={{
              flex: 1, background: 'transparent', border: 'none', outline: 'none',
              color: 'var(--text-primary)', fontSize: '14px', fontWeight: 500,
            }}
          />
          <kbd style={{
            padding: '3px 7px',
            background: 'var(--bg-glass-hi)',
            border: '1px solid var(--border)',
            borderRadius: '5px',
            fontSize: '10px', fontWeight: 700,
            color: 'var(--text-muted)',
            fontFamily: 'var(--font-mono)',
          }}>
            ESC
          </kbd>
        </div>

        <div style={{ maxHeight: '380px', overflowY: 'auto', padding: '6px' }}>
          {filtered.length === 0 ? (
            <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '12px' }}>
              No commands match "{query}"
            </div>
          ) : (
            filtered.map((cmd, i) => (
              <button
                key={cmd.id}
                onClick={() => runCommand(cmd)}
                onMouseEnter={() => setSelected(i)}
                style={{
                  width: '100%',
                  padding: '10px 14px',
                  background: i === selected ? 'var(--accent-subtle)' : 'transparent',
                  border: 'none',
                  borderRadius: '10px',
                  display: 'flex', alignItems: 'center', gap: '12px',
                  cursor: 'pointer',
                  color: i === selected ? 'var(--accent)' : 'var(--text-primary)',
                  fontSize: '13px', fontWeight: 600,
                  textAlign: 'left',
                  transition: 'background 0.15s',
                }}
              >
                <LineIcon name={cmd.icon} size={18} />
                <span style={{ flex: 1 }}>{cmd.label}</span>
                {cmd.keys && (
                  <span style={{
                    fontSize: '10px', fontWeight: 700,
                    color: 'var(--text-muted)',
                    fontFamily: 'var(--font-mono)',
                    padding: '2px 6px',
                    background: 'var(--bg-glass-hi)',
                    border: '1px solid var(--border)',
                    borderRadius: '5px',
                  }}>
                    {cmd.keys}
                  </span>
                )}
              </button>
            ))
          )}
        </div>

        <div style={{
          padding: '10px 16px',
          borderTop: '1px solid var(--border)',
          background: 'var(--bg-glass)',
          display: 'flex', gap: '14px',
          fontSize: '10px', color: 'var(--text-muted)',
          fontFamily: 'var(--font-mono)',
        }}>
          <span>↑↓ navigate</span>
          <span>↵ select</span>
          <span>esc close</span>
        </div>
      </div>
      <style>{`
        @keyframes paletteIn {
          from { opacity: 0; transform: translateX(-50%) scale(0.96); }
          to   { opacity: 1; transform: translateX(-50%) scale(1); }
        }
        @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
      `}</style>
    </>
  );
}