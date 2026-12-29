import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { DEFAULT_CENTER, DEFAULT_ZOOM, TILE_URL, TILE_ATTRIBUTION } from '../config.js';
import { markerKind } from '../lib/places.js';

import { PIN_ICON, iconHtml } from './icons.js';

function icon(place, selected) {
  const kind = markerKind(place);
  // Static markup only — the place name goes in the marker's title attribute, not here.
  return L.divIcon({
    className: 'pin-wrap',
    html: `<span class="pin pin--${kind}${selected ? ' is-selected' : ''}">${iconHtml(PIN_ICON[kind], { size: 17, strokeWidth: 2.25 })}</span>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  });
}

/**
 * Leaflet map with one marker per bathroom.
 * @param {HTMLElement} el
 * @param {{onSelect:(place)=>void, onMove:()=>void}} handlers
 */
export function createMapView(el, { onSelect, onMove }) {
  const map = L.map(el, { zoomControl: false, attributionControl: true }).setView(DEFAULT_CENTER, DEFAULT_ZOOM);
  L.control.zoom({ position: 'bottomleft' }).addTo(map);
  if (TILE_URL !== 'none') L.tileLayer(TILE_URL, { maxZoom: 19, attribution: TILE_ATTRIBUTION }).addTo(map);

  const layer = L.layerGroup().addTo(map);
  const markers = new Map(); // key -> { marker, sig }
  let me = null;

  let moveTimer;
  map.on('moveend', () => {
    clearTimeout(moveTimer);
    moveTimer = setTimeout(onMove, 350);
  });

  return {
    map,

    getBbox() {
      const b = map.getBounds();
      return { south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() };
    },

    getZoom: () => map.getZoom(),
    getCenter: () => map.getCenter(),

    /** Show these places; only changed markers are rebuilt. */
    setPlaces(places, selectedKey) {
      const keep = new Set();
      for (const place of places) {
        keep.add(place.key);
        const selected = place.key === selectedKey;
        const sig = `${markerKind(place)}|${selected}|${place.lat},${place.lon}`;
        const existing = markers.get(place.key);
        if (existing && existing.sig === sig) {
          existing.place = place;
          continue;
        }
        existing?.marker.remove();
        const entry = { sig, place };
        entry.marker = L.marker([place.lat, place.lon], {
          icon: icon(place, selected),
          title: place.name,
          alt: place.name,
          keyboard: true,
          riseOnHover: true,
          zIndexOffset: selected ? 1000 : markerKind(place) === 'code' ? 500 : 0,
        })
          .on('click', () => onSelect(entry.place))
          .addTo(layer);
        markers.set(place.key, entry);
      }
      for (const [key, entry] of markers) {
        if (!keep.has(key)) {
          entry.marker.remove();
          markers.delete(key);
        }
      }
    },

    showMe(position) {
      if (me) me.forEach((l) => l.remove());
      const ll = [position.lat, position.lon];
      me = [
        L.circle(ll, { radius: position.accuracy, color: '#2F80ED', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(map),
        L.circleMarker(ll, { radius: 7, color: '#fff', weight: 2, fillColor: '#2F80ED', fillOpacity: 1, interactive: false }).addTo(map),
      ];
    },

    flyTo(lat, lon, zoom) {
      map.flyTo([lat, lon], Math.max(zoom ?? map.getZoom(), 16), { duration: 0.6 });
    },

    /**
     * Pan so the place sits in the middle of the part of the map not covered by panels.
     * @param {{bottom?: number, right?: number}} covered pixels hidden by the details panel
     */
    panIntoView(place, { bottom = 0, right = 0 } = {}) {
      const point = map.latLngToContainerPoint([place.lat, place.lon]);
      const size = map.getSize();
      const visibleW = size.x - right;
      const visibleH = size.y - bottom;
      const margin = 40;
      const inside = point.x >= margin && point.x <= visibleW - margin && point.y >= margin && point.y <= visibleH - margin;
      if (!inside) map.panBy([point.x - visibleW / 2, point.y - visibleH / 2], { animate: true });
    },
  };
}
