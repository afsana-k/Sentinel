import React from 'react';
import ScrollReveal from './ScrollReveal';
import LineIcon, { IconTile } from './LineIcon';

export default function InfoSection({ title, subtitle, cards, tips, faqs }) {
  return (
    <>
      {/* ===== INFORMATIONAL CARDS ===== */}
      {cards && cards.length > 0 && (
        <section style={{ padding: '32px 24px', maxWidth: '1000px', margin: '0 auto' }}>
          <ScrollReveal>
            <div style={{ textAlign: 'center', marginBottom: '40px' }}>
              <h2 style={{ fontSize: 'clamp(22px, 2.8vw, 30px)', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '12px' }}>
                {title}
              </h2>
              {subtitle && (
                <p style={{ color: 'var(--text-secondary)', fontSize: '14px', maxWidth: '600px', margin: '0 auto' }}>
                  {subtitle}
                </p>
              )}
            </div>
          </ScrollReveal>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
            {cards.map((card, i) => (
              <ScrollReveal key={card.title} delay={i * 100} direction="up">
                <div className="inner-card" style={{ height: '100%', padding: '28px 24px' }}>
                  <IconTile name={card.icon} />
                  <h3 style={{ color: 'var(--text-primary)', fontSize: '16px', fontWeight: 700, marginBottom: '10px' }}>
                    {card.title}
                  </h3>
                  <p style={{ color: 'var(--text-secondary)', fontSize: '13px', lineHeight: 1.7, margin: 0 }}>
                    {card.desc}
                  </p>
                </div>
              </ScrollReveal>
            ))}
          </div>
        </section>
      )}

      {/* ===== TIPS SECTION ===== */}
      {tips && tips.length > 0 && (
        <section style={{ padding: '32px 24px', maxWidth: '1000px', margin: '0 auto' }}>
          <ScrollReveal>
            <div className="section-panel" style={{ padding: '40px 32px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
                <LineIcon name="bulb" size={24} style={{ color: 'var(--accent)' }} />
                <h3 style={{ color: 'var(--text-primary)', fontSize: '20px', fontWeight: 700, margin: 0 }}>
                  Practical Tips
                </h3>
              </div>
              <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                {tips.map((tip, i) => (
                  <li
                    key={i}
                    style={{
                      display: 'flex',
                      gap: '14px',
                      padding: '12px 0',
                      borderBottom: i < tips.length - 1 ? '1px solid var(--border)' : 'none',
                      color: 'var(--text-secondary)',
                      fontSize: '14px',
                      lineHeight: 1.6,
                    }}
                  >
                    <span style={{
                      flexShrink: 0,
                      width: '22px',
                      height: '22px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      background: 'rgba(6, 182, 212, 0.15)',
                      color: 'var(--accent)',
                      borderRadius: '50%',
                      fontSize: '11px',
                      fontWeight: 700,
                      marginTop: '2px',
                    }}>
                      {i + 1}
                    </span>
                    <span>{tip}</span>
                  </li>
                ))}
              </ul>
            </div>
          </ScrollReveal>
        </section>
      )}

      {/* ===== FAQ SECTION ===== */}
      {faqs && faqs.length > 0 && (
        <section style={{ padding: '32px 24px 80px', maxWidth: '1000px', margin: '0 auto' }}>
          <ScrollReveal>
            <div style={{ textAlign: 'center', marginBottom: '32px' }}>
              <h3 style={{ color: 'var(--text-primary)', fontSize: '22px', fontWeight: 700, marginBottom: '8px' }}>
                Frequently Asked Questions
              </h3>
              <p style={{ color: 'var(--text-secondary)', fontSize: '13px' }}>
                Common questions about this tool
              </p>
            </div>
          </ScrollReveal>

          <div style={{ display: 'grid', gap: '12px' }}>
            {faqs.map((faq, i) => (
              <ScrollReveal key={i} delay={i * 80}>
                <FAQItem question={faq.q} answer={faq.a} />
              </ScrollReveal>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function FAQItem({ question, answer }) {
  const [open, setOpen] = React.useState(false);

  return (
    <div
      className="glass-panel"
      style={{
        padding: '20px 24px',
        cursor: 'pointer',
        transition: 'all 0.25s ease',
        borderColor: open ? 'var(--accent)' : 'var(--glass-border)',
      }}
      onClick={() => setOpen(!open)}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '16px' }}>
        <h4 style={{ color: 'var(--text-primary)', fontSize: '15px', fontWeight: 600, margin: 0 }}>
          {question}
        </h4>
        <span style={{
          color: 'var(--accent)',
          fontSize: '20px',
          fontWeight: 300,
          flexShrink: 0,
          transition: 'transform 0.25s ease',
          transform: open ? 'rotate(45deg)' : 'rotate(0deg)',
        }}>
          +
        </span>
      </div>
      {open && (
        <p style={{
          color: 'var(--text-secondary)',
          fontSize: '14px',
          lineHeight: 1.7,
          marginTop: '14px',
          paddingTop: '14px',
          borderTop: '1px solid var(--border)',
          margin: '14px 0 0 0',
        }}>
          {answer}
        </p>
      )}
    </div>
  );
}