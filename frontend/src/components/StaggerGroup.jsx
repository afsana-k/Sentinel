import ScrollReveal from './ScrollReveal';

export default function StaggerGroup({
  children,
  step = 100,        // ms between each child
  direction = 'up',
  distance = 30,
  className,
  style = {},
}) {
  const items = Array.isArray(children) ? children : [children];
  return (
    <div className={className} style={style}>
      {items.map((child, i) => (
        <ScrollReveal
          key={i}
          delay={i * step}
          direction={direction}
          distance={distance}
        >
          {child}
        </ScrollReveal>
      ))}
    </div>
  );
}