import { placementCorners, type Handle, type Placement } from '../../../core/floating'
import type { Point } from '../../../core/geometry'
import type { StretchedView } from '../../../core/view'

/** Tutamaklar kutudan biraz dışarıda durur; küçük parçaların içi de tutulabilsin diye. */
const OFFSET = 7
const REACH = 8
const ROTATE_REACH = 26
/** Kenar bu kadar kısaysa ortasına tutamak konmaz. */
const MIN_SIDE = 44

/** Tutamakların ekrandaki yerleri. */
export function handlePoints(box: Placement, view: StretchedView): { handle: Exclude<Handle, string>; point: Point }[] {
  const corners = placementCorners(box).map(({ x, y }) => ({ x: view.x + x * view.scaleX, y: view.y + y * view.scaleY }))
  const [a, b, c, d] = corners
  const along = { x: b.x - a.x, y: b.y - a.y }
  const down = { x: d.x - a.x, y: d.y - a.y }
  const width = Math.hypot(along.x, along.y)
  const height = Math.hypot(down.x, down.y)
  const center = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 }
  const place = (x: -1 | 0 | 1, y: -1 | 0 | 1) => {
    const u = x * (width / 2 + OFFSET)
    const v = y * (height / 2 + OFFSET)
    return {
      handle: { x, y },
      point: {
        x: center.x + (u * along.x) / width + (v * down.x) / height,
        y: center.y + (u * along.y) / width + (v * down.y) / height,
      },
    }
  }
  return [
    place(-1, -1), place(1, -1), place(1, 1), place(-1, 1),
    ...(width >= MIN_SIDE ? [place(0, -1), place(0, 1)] : []),
    ...(height >= MIN_SIDE ? [place(1, 0), place(-1, 0)] : []),
  ]
}

/** İmlecin altındaki tutamak: köşe ve kenarlar boyutlandırır, içerisi taşır, köşelerin dışı döndürür. */
export function handleAt(box: Placement, view: StretchedView, at: Point): Handle | null {
  const points = handlePoints(box, view)
  const distance = ({ x, y }: Point): number => Math.hypot(x - at.x, y - at.y)
  const grabbed = points.find(({ point }) => distance(point) <= REACH)
  if (grabbed) return grabbed.handle
  const corners = placementCorners(box).map(({ x, y }) => ({ x: view.x + x * view.scaleX, y: view.y + y * view.scaleY }))
  const isInside = corners.every((corner, index) => {
    const next = corners[(index + 1) % 4]
    return (next.x - corner.x) * (at.y - corner.y) - (next.y - corner.y) * (at.x - corner.x) >= 0
  })
  if (isInside) return 'move'
  return points.slice(0, 4).some(({ point }) => distance(point) <= ROTATE_REACH) ? 'rotate' : null
}

export function handleCursor(handle: Handle, angle: number): string {
  if (handle === 'move') return 'move'
  if (handle === 'rotate') return 'alias'
  const direction = (Math.atan2(handle.y, handle.x) * 180) / Math.PI + angle
  const step = ((Math.round(direction / 45) % 4) + 4) % 4
  return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][step]
}
