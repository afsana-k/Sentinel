import { useEffect, useRef, useState } from 'react';

export default function ScrollReveal({
  children,
  delay = 0,
  duration = 0.9,
  direction = 'up', // up | down | left | right | scale | fade
  distance = 40,
  once = true,
  threshold = 0.15,
  className,
  style = {},
}) {
  const ref = useRef(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const obs = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          if (once) obs.unobserve(el);
        } else if (!once) {
          setVisible(false);
        }
      },
      { threshold, rootMargin: '0px 0px -60px 0px' }
    );

    obs.observe(el);
    return () => obs.disconnect();
  }, [once, threshold]);

  const getTransform = () => {
    if (visible) return 'translate3d(0, 0, 0) scale(1)';
    switch (direction) {
      case 'up':    return `translate3d(0, ${distance}px, 0)`;
      case 'down':  return `translate3d(0, -${distance}px, 0)`;
      case 'left':  return `translate3d(${distance}px, 0, 0)`;
      case 'right': return `translate3d(-${distance}px, 0, 0)`;
      case 'scale': return 'scale(0.92)';
      case 'fade':  return 'none';
      default:      return `translate3d(0, ${distance}px, 0)`;
    }
  };

  return (
    <div
      ref={ref}
      className={className}
      style={{
        opacity: visible ? 1 : 0,
        transform: getTransform(),
        filter: visible ? 'blur(0)' : 'blur(4px)',
        transition: `
          opacity ${duration}s cubic-bezier(0.22, 1, 0.36, 1) ${delay}ms,
          transform ${duration}s cubic-bezier(0.22, 1, 0.36, 1) ${delay}ms,
          filter ${duration}s cubic-bezier(0.22, 1, 0.36, 1) ${delay}ms
        `,
        willChange: 'opacity, transform, filter',
        ...style,
      }}
    >
      {children}
    </div>
  );
}