/**
 * SVG displacement map for Liquid Glass edge refraction on the tab bar. Works in Chromium only
 * (Android Chrome); Safari shows the plain blur, and the design is finished without it.
 * Turned off in the Lite tier and under Reduce Transparency.
 */
import { useEffect } from 'react';
import { usePrefs } from '../../lib/prefs';
import { getTier } from '../motion/director';

/** Chromium-based browsers (Chrome, Edge, Samsung Internet…) but not iOS, where every browser is WebKit. */
const isChromium = () =>
  typeof navigator !== 'undefined' &&
  /Chrome\/|Chromium\//.test(navigator.userAgent) &&
  !/CriOS|iPhone|iPad/.test(navigator.userAgent);

export function GlassFilters() {
  const { transparencyReduced, quality } = usePrefs();
  useEffect(() => {
    const on = isChromium() && !transparencyReduced && getTier() === 'full';
    document.documentElement.dataset.refraction = on ? 'on' : 'off';
  }, [transparencyReduced, quality]);
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false">
      <filter id="tyt-refract" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
        {/* lens map: strong at the edges, nearly none in the centre */}
        <feImage
          result="map"
          preserveAspectRatio="none"
          href={`data:image/svg+xml;utf8,${encodeURIComponent(
            `<svg xmlns='http://www.w3.org/2000/svg' width='200' height='60'><defs><linearGradient id='x' x1='0' x2='1'><stop offset='0' stop-color='#f00'/><stop offset='.18' stop-color='#800'/><stop offset='.82' stop-color='#800'/><stop offset='1' stop-color='#000'/></linearGradient><linearGradient id='y' y1='0' y2='1' x1='0' x2='0'><stop offset='0' stop-color='#0f0'/><stop offset='.3' stop-color='#080'/><stop offset='.7' stop-color='#080'/><stop offset='1' stop-color='#000'/></linearGradient></defs><rect width='200' height='60' fill='url(#x)'/><rect width='200' height='60' fill='url(#y)' style='mix-blend-mode:screen'/></svg>`,
          )}`}
        />
        <feDisplacementMap in="SourceGraphic" in2="map" scale="18" xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </svg>
  );
}
