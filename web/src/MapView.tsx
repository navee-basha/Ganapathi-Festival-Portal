import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { LatLng } from './lib';
import { useLang } from './lib';

export type Marker = { key: string; at: LatLng; icon: string; color: string; title: string; text?: string; link?: string; onClick?: () => void };
export type Line = { key: string; points: [number, number][]; color: string; dash?: boolean; weight?: number };
export const colors = { approved: '#15803D', pending: '#B45309', changes_needed: '#B45309', rejected: '#BA1A1A', blue: '#0B57D0', grey: '#5F6368', purple: '#6D28D9' } as Record<string, string>;
const SHIVAMOGGA: LatLng = { lat: 13.9299, lng: 75.5681 };

const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/', ESRI_BY = 'Powered by <a href="https://www.esri.com">Esri</a>';
type Base = 'osm' | 'street' | 'satellite';
const bases: Record<Base, () => L.TileLayer[]> = {
  osm: () => [L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' })],
  street: () => [L.tileLayer(ESRI + 'World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, maxNativeZoom: 18, attribution: ESRI_BY + ' | Esri, HERE, Garmin, OpenStreetMap contributors' })],
  satellite: () => [L.tileLayer(ESRI + 'World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, maxNativeZoom: 18, attribution: 'Tiles &copy; Esri World Imagery' }), L.tileLayer(ESRI + 'Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, maxNativeZoom: 18, zIndex: 2 })],
};
const savedBase = (): Base => { try { const v = localStorage.getItem('map'); return v && v in bases ? v as Base : 'satellite'; } catch { return 'satellite'; } };

/** OSM, street or satellite map with pins and lines. Labels are added as plain text, never as HTML. */
export function MapView({ markers = [], lines = [], center, onPick, circle, fit, className = 'h-96', label }: { markers?: Marker[]; lines?: Line[]; center?: LatLng | null; onPick?: (p: LatLng) => void; circle?: number; fit?: boolean; className?: string; label: string }) {
  const box = useRef<HTMLDivElement>(null), map = useRef<L.Map>(null), layer = useRef<L.LayerGroup>(null), pick = useRef(onPick), fitted = useRef(false), nav = useNavigate(), { L: T } = useLang(), [base, setBase] = useState<Base>(savedBase);
  pick.current = onPick;
  useEffect(() => {
    const m = L.map(box.current!, { scrollWheelZoom: false }).setView(center ?? SHIVAMOGGA, center ? 16 : 13);
    m.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
    layer.current = L.layerGroup().addTo(m); map.current = m; fitted.current = false;
    m.on('click', e => pick.current?.({ lat: e.latlng.lat, lng: e.latlng.lng }));
    const ro = new ResizeObserver(() => m.invalidateSize()); ro.observe(box.current!);
    // Leaflet ends a zoom with a timer. Without this the timer would run on a map that is already gone.
    return () => { ro.disconnect(); (m as unknown as { _animatingZoom: boolean })._animatingZoom = false; m.remove(); map.current = null; };
  }, []);
  useEffect(() => { const m = map.current!, tiles = bases[base]().map(t => t.addTo(m)); return () => tiles.forEach(t => t.remove()); }, [base]);
  const choose = (b: Base) => { setBase(b); try { localStorage.setItem('map', b); } catch { /* choice is not remembered */ } };
  useEffect(() => { if (center && map.current) map.current.setView(center, Math.max(map.current.getZoom(), 15)); }, [center?.lat, center?.lng]);
  const data = JSON.stringify([markers, lines, circle, center]);
  useEffect(() => {
    const g = layer.current!; g.clearLayers();
    for (const l of lines) L.polyline(l.points, { color: l.color, weight: l.weight ?? 5, opacity: 0.8, dashArray: l.dash ? '8 10' : undefined, interactive: false }).addTo(g);
    if (circle && center) L.circle(center, { radius: circle, color: colors.blue, weight: 1, fillOpacity: 0.05, interactive: false }).addTo(g);
    for (const m of markers) {
      const mk = L.marker(m.at, { title: m.title, alt: m.title, keyboard: true, icon: L.divIcon({ className: '', iconSize: [30, 30], html: `<span class="pin" style="background:${m.color};width:30px;height:30px"><span class="icon">${m.icon}</span></span>` }) });
      if (m.onClick) { mk.on('click', m.onClick).addTo(g); continue; }
      const el = document.createElement('div'), b = document.createElement('strong'); b.textContent = m.title; el.append(b);
      if (m.text) { const p = document.createElement('div'); p.textContent = m.text; el.append(p); }
      if (m.link) { const a = document.createElement('a'); a.href = m.link; a.textContent = T('Open', 'ತೆರೆಯಿರಿ'); a.onclick = e => { e.preventDefault(); nav(m.link!); }; el.append(a); }
      mk.bindPopup(el).addTo(g);
    }
    if (fit && !fitted.current) { const all = [...markers.map(m => [m.at.lat, m.at.lng] as [number, number]), ...lines.flatMap(l => l.points)]; if (all.length) { map.current!.fitBounds(L.latLngBounds(all), { padding: [30, 30], maxZoom: 16, animate: false }); fitted.current = true; } }
  }, [data, T]);
  const names: [Base, string][] = [['osm', 'OSM'], ['street', T('Street', 'ರಸ್ತೆ')], ['satellite', T('Satellite', 'ಉಪಗ್ರಹ')]];
  return <div className={`relative w-full rounded border border-outline-variant overflow-hidden ${className}`}>
    <div ref={box} role="region" aria-label={label} className="w-full h-full" />
    <div role="group" aria-label={T('Map type', 'ನಕ್ಷೆಯ ವಿಧ')} className="no-print absolute top-2 right-2 z-10 flex gap-0.5 p-0.5 rounded-full bg-surface-container-lowest border border-outline-variant shadow">{names.map(([b, n]) => <button key={b} type="button" aria-pressed={base === b} onClick={() => choose(b)} className={`px-3 py-1.5 rounded-full font-label text-label-sm ${base === b ? 'bg-primary text-on-primary' : 'text-on-surface hover:bg-surface-container'}`}>{n}</button>)}</div>
  </div>;
}
