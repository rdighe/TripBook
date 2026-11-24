// A trip's (or a day's) real route as a small line drawing (as web/shell.js routeSketch).
import Svg, { Circle, Path } from 'react-native-svg';

export function RouteSketch({ points, color, w = 300, h = 132, pad = 18, fill = '#fff' }: { points: [number, number][]; color: string; w?: number; h?: number; pad?: number; fill?: string }) {
  const pts = (points || []).filter(p => p && isFinite(p[0]) && isFinite(p[1]));
  if (!pts.length) return <Svg width="100%" height="100%" viewBox={`0 0 ${w} ${h}`}><Circle cx={w / 2} cy={h / 2} r={5} fill="none" stroke={color} strokeWidth={2} opacity={0.5} /></Svg>;
  const xs = pts.map(p => p[1]), ys = pts.map(p => -p[0]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const s = Math.min((w - 2 * pad) / Math.max(maxX - minX, 1e-6), (h - 2 * pad) / Math.max(maxY - minY, 1e-6));
  const ox = (w - (maxX - minX) * s) / 2, oy = (h - (maxY - minY) * s) / 2;
  const P = pts.map(p => [ox + (p[1] - minX) * s, oy + (-p[0] - minY) * s]);
  const d = P.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
  const sw = w > 120 ? 2.5 : 2, r = w > 120 ? 3.5 : 2.6, end = P[P.length - 1];
  return (
    <Svg width="100%" height="100%" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMid meet">
      <Path d={d} fill="none" stroke={color} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
      {P.slice(0, -1).map((p, i) => <Circle key={i} cx={p[0]} cy={p[1]} r={r} fill={color} />)}
      <Circle cx={end[0]} cy={end[1]} r={r + 2} fill={fill} stroke={color} strokeWidth={sw} />
    </Svg>
  );
}
