'use client';

import { desktopOnly } from './DesktopOnly';

/**
 * Lazy, desktop-only 3D fabric for the hero. Phones never download three.js;
 * the server-rendered poster image underneath is the LCP element and fallback.
 */
export const HeroFabric = desktopOnly(() => import('./three/FabricCanvas'));
