export type AtmosphereTheme = 'morning' | 'afternoon' | 'evening' | 'night';
export type AtmosphereThemeSetting = 'auto' | AtmosphereTheme;
export type FogIntensity = 'light' | 'moderate' | 'dense';

export function getTimeBasedTheme(
  departureTime?: string | null,
  now: Date = new Date()
): AtmosphereTheme {
  const departure = departureTime ? new Date(departureTime) : null;
  const hour =
    departure && !Number.isNaN(departure.getTime()) ? departure.getHours() : now.getHours();

  if (hour >= 5 && hour < 8) return 'morning';
  if (hour >= 8 && hour < 16) return 'afternoon';
  if (hour >= 16 && hour < 19) return 'evening';
  return 'night';
}
