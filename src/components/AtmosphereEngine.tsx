import type { AtmosphereTheme, FogIntensity } from '../lib/atmosphere';

interface AtmosphereEngineProps {
  theme: AtmosphereTheme;
  intensity: FogIntensity;
}

export function AtmosphereEngine({ theme, intensity }: AtmosphereEngineProps) {
  return (
    <div
      className="global-atmosphere"
      data-theme={theme}
      data-intensity={intensity}
      aria-hidden="true"
    >
      <span className="global-atmosphere-glow" />
      <span className="global-fog-layer global-fog-back" />
      <span className="global-fog-layer global-fog-front" />
    </div>
  );
}
