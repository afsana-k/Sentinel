import { useEffect, useRef, useState } from 'react';

export default function ParallaxLayer({
  children,
  speed = 0.3,        // 0 = static, 1 = normal scroll, 0.3 = slow drift
  className,
  style = {},
}) {
  const ref = useRef(null);
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    const onScroll = () => {
      const el = ref.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const windowH = window.innerHeight;
      // Compute how far the element is from center of viewport
      const distanceFromCenter = rect.top + rect.height / 2 - windowH / 2;
      setOffset(distanceFromCenter * speed);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [speed]);

  return (
    <div
      ref={ref}
      className={className}
      style={{
        transform: `translate3d(0, ${-offset}px, 0)`,
        willChange: 'transform',
        ...style,
      }}
    >
      {children}
    </div>
  );
}