import React, { useState } from 'react';
import { useTheme } from '../context/ThemeContext';
import { useLoading } from '../context/LoadingContext';

const videoMap = {
  light: '/videos/light-scanner.mp4',
  dark: '/videos/dark-scanner.mp4',
  blue: '/videos/blue-scanner.mp4',
  green: '/videos/green-scanner.mp4',
  red: '/videos/red-scanner.mp4',
};

const fallbackGradients = {
  light: 'linear-gradient(135deg, #f3f7f98e 0%, #bae5fd08 100%)',
  dark: 'linear-gradient(135deg, #0a0e2756 0%, #1a227e52 100%)',
  blue: 'linear-gradient(135deg, #02041143 0%, #1a227e00 100%)',
  green: 'linear-gradient(135deg, #052e1649 0%, #14532d50 100%)',
  red: 'linear-gradient(135deg, #450a0a4d 0%, #7f1d1d5d 100%)',
};

export default function ThemeBackground({ children }) {
  const { theme } = useTheme();
  const { isLoading } = useLoading();
  const [videoError, setVideoError] = useState(false);

  // Scan progress is shown inside each page now, so the background stays the same while loading.
  const videoSrc = videoMap[theme] || videoMap.dark;
  const gradient = fallbackGradients[theme] || fallbackGradients.dark;

  const getOverlay = () => {
    if (theme === 'light') return 'rgba(254, 251, 253, 0.6)';
    if (theme === 'blue') return 'rgba(0, 1, 3, 0.43)';
    if (theme === 'green') return 'rgba(1, 8, 5, 0.27)';
    if (theme === 'red') return 'rgba(22, 1, 1, 0.35)';
    return 'rgba(1, 2, 7, 0.56)';
  };

  return (
    <div style={{ position: 'relative', minHeight: children ? '100vh' : 0, overflow: 'hidden' }}>
      <div
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: '100%',
          height: '100%',
          background: gradient,
          zIndex: -3,
        }}
      />

      <video
        key={videoSrc}
        autoPlay
        loop
        muted
        playsInline
        preload="auto"
        onError={() => setVideoError(true)}
        onLoadedData={() => setVideoError(false)}
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          zIndex: -2,
          opacity: videoError ? 0 : theme === 'light' ? 0.75 : 0.9,
          transition: 'opacity 0.4s ease',
        }}
      >
        <source src={videoSrc} type="video/mp4" />
      </video>

      <div
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: '100%',
          height: '100%',
          background: getOverlay(),
          zIndex: -1,
          transition: 'background 0.5s ease',
        }}
      />


      <div style={{ position: 'relative', zIndex: 1 }}>{children}</div>
    </div>
  );
}