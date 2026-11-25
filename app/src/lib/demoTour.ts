// Development builds only: step through screens on a timer, for App Store screenshots taken from the Simulator
// (docs/app-store/). EXPO_PUBLIC_DEMO_TOUR="/trip/ID|/trip/ID/itinerary|…" and EXPO_PUBLIC_DEMO_STEP=9000 (ms).
// Does nothing in a release build.
import { router } from 'expo-router';

export function startDemoTour() {
  const tour = __DEV__ ? process.env.EXPO_PUBLIC_DEMO_TOUR : '';
  if (!tour) return;
  const steps = tour.split('|').filter(Boolean), every = +(process.env.EXPO_PUBLIC_DEMO_STEP || 9000);
  steps.forEach((href, i) => setTimeout(() => {
    if (href === 'back') return router.back();
    if (href.startsWith('replace:')) return router.replace(href.slice(8) as any);
    router.push(href as any);
  }, 4000 + i * every));
}
