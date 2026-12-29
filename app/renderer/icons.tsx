import type { ReactNode } from 'react'
import type { Tool } from '../../core/editor'

const TOOL_SHAPES: Record<Tool, ReactNode> = {
  marquee: <rect x="3.5" y="4.5" width="13" height="11" strokeDasharray="2.4 2.4" />,
  ellipseMarquee: <ellipse cx="10" cy="10" rx="6.8" ry="5.8" strokeDasharray="2.4 2.4" />,
  lasso: (
    <path d="M6.2 13.4C4.3 12.6 3 11 3 9.1c0-3 3.2-5.4 7.2-5.4s7 2.2 7 5-2.9 5-6.8 5c-1.2 0-2.3-.2-3.3-.5M6.9 13.2a1.5 1.5 0 1 0-1.6 1.7c.3 1-.1 1.9-1.3 2.4" />
  ),
  polygonLasso: <path d="M4 14.5L3.5 6.5l6.5 3 6.5-5v10L8 13.7z" />,
  magicWand: (
    <>
      <path d="M3.5 16.5l8.3-8.3" strokeWidth="2.4" />
      <path d="M13.2 2.8v3M13.2 10.2v2M8.8 6.5h2M15.6 6.5h2M16.3 3.4l-1.3 1.3M16.3 9.6L15 8.3" />
    </>
  ),
  move: <path d="M10 2.5v15M2.5 10h15M7.8 4.7L10 2.5l2.2 2.2M7.8 15.3l2.2 2.2 2.2-2.2M4.7 7.8L2.5 10l2.2 2.2M15.3 7.8l2.2 2.2-2.2 2.2" />,
  pencil: <path d="M3.5 16.5l.8-3.4 9.3-9.3a1.4 1.4 0 0 1 2 0l.6.6a1.4 1.4 0 0 1 0 2l-9.3 9.3zM11.7 5.7l2.6 2.6" />,
  eraser: (
    <path d="M9 16.5h8M3.9 11.7l7.6-7.6a1.4 1.4 0 0 1 2 0l2.9 2.9a1.4 1.4 0 0 1 0 2l-7.5 7.5H6.6l-2.7-2.7a1.5 1.5 0 0 1 0-2.1zM7.6 8l4.9 4.9" />
  ),
  eyedropper: (
    <>
      <path d="M10 5.4l4.6 4.6M11 7.2l-6.3 6.3-.9 2.7 2.7-.9L12.8 9" />
      <path d="M12.4 6.2l1.7-1.8a1.05 1.05 0 0 1 1.5 1.5l-1.8 1.7z" fill="currentColor" strokeWidth="2.6" />
    </>
  ),
  bucket: (
    <>
      <path d="M7 3l7.6 7.6-5.4 5.4a1.4 1.4 0 0 1-2 0L3 11.8a1.4 1.4 0 0 1 0-2l5.3-5.4M2.9 10.6h11.7" />
      <path d="M17 12.3c.9 1.3 1.4 2 1.4 2.8a1.4 1.4 0 0 1-2.8 0c0-.8.5-1.5 1.4-2.8z" fill="currentColor" />
    </>
  ),
  gradient: (
    <>
      <rect x="3.5" y="4.5" width="13" height="11" />
      <path d="M5.5 5v10M7.5 5v10" strokeWidth="2.2" />
      <path d="M10.5 5v10" />
      <path d="M13.5 5v10" strokeDasharray="1.5 1.8" />
    </>
  ),
  replaceColor: (
    <>
      <path d="M3.5 3.5h6v6h-6z" fill="currentColor" />
      <path d="M10.5 10.5h6v6h-6zM12.5 4.5h1.7a1.5 1.5 0 0 1 1.5 1.5v2M13.9 6.6l1.8 1.8 1.8-1.8M7.5 15.5H6a1.5 1.5 0 0 1-1.5-1.5v-1.8" />
    </>
  ),
  line: <path d="M4 16L16 4" />,
  rectangle: <rect x="3.5" y="4.5" width="13" height="11" />,
  filledRectangle: <rect x="3.5" y="4.5" width="13" height="11" fill="currentColor" />,
  ellipse: <ellipse cx="10" cy="10" rx="6.8" ry="5.8" />,
  filledEllipse: <ellipse cx="10" cy="10" rx="6.8" ry="5.8" fill="currentColor" />,
  curve: <path d="M3.5 15.5C5 4 12 18 16.5 4.5" />,
  polygon: <path d="M10 3.5l6.5 4.8-2.5 7.7H6L3.5 8.3z" fill="currentColor" fillOpacity=".35" />,
  contour: <path d="M5 6.5c2-3.5 5-1 7-1.5s5 1 4 4-1 3-2 5-4 1.500-6 1.500-5-1-4.500-4 .500-3 1.500-5z" fill="currentColor" fillOpacity=".35" />,
  spray: (
    <>
      <path d="M8.500 8h6v9h-6zM10 8V5.500h3V8" />
      <path d="M6.500 5.500h.1M4 3.500h.1M4 7.500h.1M6.500 2.500h.1M2 5.500h.1" strokeWidth="1.800" />
    </>
  ),
  blur: <path d="M10 3c2.800 3.700 4.700 6 4.700 8.700a4.700 4.700 0 0 1-9.400 0C5.300 9 7.200 6.700 10 3zM12.500 12a2.500 2.500 0 0 1-2.200 2.200" />,
  shade: (
    <>
      <circle cx="10" cy="10" r="6.8" />
      <path d="M10 3.2a6.8 6.8 0 0 1 0 13.6z" fill="currentColor" />
    </>
  ),
  smudge: <path d="M6 10.500V4.800a1.200 1.200 0 0 1 2.400 0V9l5 1.200a2 2 0 0 1 1.600 2.100l-.3 4.700H8.500L4.200 12a1.200 1.200 0 0 1 1.800-1.500M12 5.500h5M13.500 3l3.500 2.500L13.500 8" />,
  jumble: <path d="M3 6h3.500l6 8H17M3 14h3.500l1.600-2.100M10.500 8.700L12.500 6H17M15 4l2 2-2 2M15 12l2 2-2 2" />,
  slice: <path d="M3 13.500L13.200 3.300a1.900 1.900 0 0 1 2.700 2.700L9 13l-3.500.500zM5.500 13.500L3.500 17M11 16.500h6" />,
  hand: (
    <path d="M7 10V5.3a1.15 1.15 0 0 1 2.3 0V9M9.3 9V4.1a1.15 1.15 0 0 1 2.3 0V9M11.6 9V5a1.15 1.15 0 0 1 2.3 0v4.8M13.9 8.2a1.1 1.1 0 0 1 2.2 0v4.1a4.9 4.9 0 0 1-4.9 4.9h-.7a4.9 4.9 0 0 1-3.8-1.8l-3-3.8a1.2 1.2 0 0 1 1.8-1.5L7 11.7" />
  ),
}

const SHAPES = {
  ...TOOL_SHAPES,
  close: <path d="M6 6l8 8M14 6l-8 8" />,
  gear: (
    <>
      <path d="M8.600 2.800h2.800l.4 2 1.600.9 1.900-.7 1.400 2.400-1.500 1.300v1.800l1.500 1.300-1.400 2.400-1.900-.7-1.600.9-.4 2H8.600l-.4-2-1.600-.9-1.900.7-1.400-2.400 1.500-1.300V8.700L3.300 7.400 4.700 5l1.900.7 1.600-.9z" />
      <circle cx="10" cy="9.600" r="2.300" />
    </>
  ),
  swap: <path d="M6.5 4.5h6a3 3 0 0 1 3 3v6M12.8 11l2.7 2.7 2.7-2.7M9 1.8L6.3 4.5 9 7.2" />,
  panels: <path d="M3 4h14v12H3zM8 4v12M8 11h9" />,
  more: <path d="M5 10h.1M10 10h.1M15 10h.1" strokeWidth="2.4" />,
  harmony: (
    <>
      <circle cx="10" cy="10" r="7" strokeDasharray="2 2" />
      <path d="M10 4.5l4.8 8.3H5.200z" />
    </>
  ),
  chevron: <path d="M7.5 5l5 5-5 5" />,
  minus: <path d="M5 10h10" />,
  plus: <path d="M5 10h10M10 5v10" />,
  fit: <path d="M4 7.5V4h3.5M12.5 4H16v3.5M16 12.5V16h-3.5M7.5 16H4v-3.5" />,
  eye: (
    <>
      <path d="M2.5 10S5.3 5 10 5s7.5 5 7.5 5-2.8 5-7.5 5-7.5-5-7.5-5z" />
      <circle cx="10" cy="10" r="2.2" fill="currentColor" />
    </>
  ),
  eyeOff: <path d="M3 9c1.7 2.2 4 3.5 7 3.5S15.3 11.2 17 9M10 12.5V15M5.7 11.5L4.3 13.7M14.3 11.5l1.4 2.2" />,
  lock: <path d="M5 9.5h10v7H5zM7 9.5V7a3 3 0 0 1 6 0v2.5" fill="currentColor" fillOpacity=".25" />,
  unlock: <path d="M5 9.5h10v7H5zM7 9.5V6.5a3 3 0 0 1 5.8-1" />,
  folder: <path d="M3 5.5h5l1.5 2H17v8H3z" />,
  folderOpen: <path d="M3 15.5v-10h5l1.5 2h6v2M3 15.5l2.3-6H18l-2.3 6z" />,
  copy: <path d="M7 7h9.5v9.5H7zM4 13H3.5V3.5H13V4" />,
  up: <path d="M10 16V4.5M5.5 9L10 4.5 14.5 9" />,
  down: <path d="M10 4v11.5M5.5 11l4.5 4.5 4.5-4.5" />,
  merge: <path d="M4 3.5h12M10 6v6M7 9.5l3 3 3-3M4 15h12v2H4z" />,
  sliders: <path d="M3 6h7M14 6h3M3 14h3M10 14h7M12 4a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM8 12a2 2 0 1 1 0 4 2 2 0 0 1 0-4z" />,
  trash: <path d="M4 5.5h12M8 5.5v-2h4v2M5.5 5.5l.7 11h7.6l.7-11M8.5 8.5v5M11.5 8.5v5" />,
  frameAdd: <path d="M3.5 4.5h9v11h-9zM15 7v6M12.5 10h5" />,
  frameEmpty: <path d="M3.5 4.5h9v11h-9zM15.5 8v4M13.8 10h3.4" strokeDasharray="2.2 1.6" />,
  frameRemove: <path d="M3.5 4.5h9v11h-9zM14.5 10h3.5" />,
  first: <path d="M5 5v10M15 5l-7 5 7 5z" />,
  previous: <path d="M13 5l-7 5 7 5z" />,
  play: <path d="M6 4.5l9.5 5.5L6 15.5z" fill="currentColor" />,
  pause: <path d="M7 5v10M13 5v10" strokeWidth="2.6" />,
  next: <path d="M7 5l7 5-7 5z" />,
  last: <path d="M15 5v10M5 5l7 5-7 5z" />,
  loop: <path d="M4 10V8.5a3 3 0 0 1 3-3h8.5M13 3l2.5 2.5L13 8M16 10v1.5a3 3 0 0 1-3 3H4.5M7 17l-2.5-2.5L7 12" />,
  onion: <path d="M3 3h9v9H3zM5.5 5.5h9v9h-9zM8 8h9v9H8z" />,
  tag: <path d="M3.5 3.5H10l6.8 6.8-6.5 6.5L3.5 10zM6.8 6.8h.1" />,
  preview: <path d="M3 4h14v12H3zM8.5 7.5l4 2.5-4 2.5z" />,
  symmetryX: <path d="M10 3v14M7.500 6L3 14h4.500zM12.500 6L17 14h-4.500z" />,
  symmetryY: <path d="M3 10h14M6 7.500L14 3v4.500zM6 12.500l8 4.500v-4.500z" />,
  rotate: <path d="M15 4v4h-4M14.700 7.800a6 6 0 1 0 1.200 3.700" />,
  save: <path d="M4 4h9.500L16 6.500V16H4zM7 4v4h5V4M7 16v-4.500h6V16" />,
  sort: <path d="M4 5h12M4 10h8M4 15h4" />,
  swatches: <path d="M3.5 3.5h5.5v5.5H3.5zM11 3.5h5.5v5.5H11zM3.5 11h5.5v5.5H3.5zM11 11h5.5v5.5H11z" />,
  reset: <path d="M5 4v4h4M5.3 7.8a6 6 0 1 1-1.2 3.7" />,
}

export type IconName = keyof typeof SHAPES

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 20 20" aria-hidden="true">
      {SHAPES[name]}
    </svg>
  )
}
