import L from './leafletGlobal.js';
import 'leaflet.markercluster';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import {
  DEFAULT_CENTER, DEFAULT_ZOOM, TILE_URL, TILE_ATTRIBUTION, FALLBACK_TILE_URL, FALLBACK_TILE_ATTRIBUTION,
} from '../config.js';
import { markerKind } from '../lib/places.js';
import { pinHtml } from './icons.js';

/** Pins group into numbered clusters only when zoomed out; from this zoom on, every pin shows. */
export const CLUSTER_UNTIL_ZOOM = 16;

function icon(place, selected) {
  // Static markup only: the place name goes in the marker's title attribute, not here.
  return L.divIcon({
    className: 'pin-wrap',
    html: pinHtml(markerKind(place), { selected }),
    iconSize: [32, 42],
    iconAnchor: [16, 41], // the tip of the teardrop sits on the exact spot
  });
}

function clusterIcon(cluster) {
  const count = cluster.getChildCount();
  const hasCode = cluster.getAllChildMarkers().some((m) => m.options.kind === 'code');
  return L.divIcon({
    className: 'cluster-wrap',
    html: `<span class="cluster${hasCode ? ' cluster--code' : ''}" title="${count} bathrooms. Tap to zoom in">${count}</span>`,
    iconSize: [40, 40],
  });
}

/**
 * Base map: CARTO Positron (OpenStreetMap tiles when no CARTO key is built in). If CARTO's
 * tiles are refused outright (key restricted to other sites, quota, outage), switch to
 * OpenStreetMap's own tiles so the map never goes blank.
 */
function addBaseMap(map) {
  if (TILE_URL === 'none') return;
  if (TILE_URL === FALLBACK_TILE_URL) {
    L.tileLayer(FALLBACK_TILE_URL, { maxZoom: 20, maxNativeZoom: 19, attribution: FALLBACK_TILE_ATTRIBUTION }).addTo(map);
    return;
  }
  const layer = L.tileLayer(TILE_URL, { maxZoom: 20, maxNativeZoom: 18, attribution: TILE_ATTRIBUTION }).addTo(map);
  let loaded = 0;
  let failed = 0;
  const onLoad = () => loaded++;
  const onError = () => {
    if (++failed < 4 || loaded > 0) return;
    // Only drop our own listeners: Leaflet removes the layer's map credit on its 'remove' event.
    layer.off('tileload', onLoad).off('tileerror', onError);
    map.removeLayer(layer);
    L.tileLayer(FALLBACK_TILE_URL, { maxZoom: 20, maxNativeZoom: 19, attribution: FALLBACK_TILE_ATTRIBUTION }).addTo(map);
  };
  layer.on('tileload', onLoad).on('tileerror', onError);
}

/**
 * Leaflet map with one marker per bathroom.
 * @param {HTMLElement} el
 * @param {{onSelect:(place)=>void, onMove:()=>void}} handlers
 */
export function createMapView(el, { onSelect, onMove }) {
  const map = L.map(el, { zoomControl: false, attributionControl: true, maxZoom: 20 }).setView(DEFAULT_CENTER, DEFAULT_ZOOM);
  L.control.zoom({ position: 'bottomleft' }).addTo(map);
  addBaseMap(map);

  const layer = L.markerClusterGroup({
    showCoverageOnHover: false,
    spiderfyOnMaxZoom: false,
    disableClusteringAtZoom: CLUSTER_UNTIL_ZOOM,
    maxClusterRadius: 48,
    // Only the visible area's bathrooms are loaded anyway; keeping them all on the page is cheap.
    removeOutsideVisibleBounds: false,
    iconCreateFunction: clusterIcon,
  }).addTo(map);
  const markers = new Map(); // key -> { marker, sig, place }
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
      const added = [];
      for (const place of places) {
        keep.add(place.key);
        const selected = place.key === selectedKey;
        const kind = markerKind(place);
        const sig = `${kind}|${selected}|${place.lat},${place.lon}`;
        const existing = markers.get(place.key);
        if (existing && existing.sig === sig) {
          existing.place = place;
          continue;
        }
        if (existing) layer.removeLayer(existing.marker);
        const entry = { sig, place };
        entry.marker = L.marker([place.lat, place.lon], {
          icon: icon(place, selected),
          kind,
          title: place.name,
          alt: place.name,
          keyboard: true,
          riseOnHover: true,
          zIndexOffset: selected ? 1000 : kind === 'code' ? 500 : 0,
        }).on('click', () => onSelect(entry.place));
        added.push(entry.marker);
        markers.set(place.key, entry);
      }
      const removed = [];
      for (const [key, entry] of markers) {
        if (!keep.has(key)) {
          removed.push(entry.marker);
          markers.delete(key);
        }
      }
      if (removed.length) layer.removeLayers(removed);
      if (added.length) layer.addLayers(added);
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
      // Never stop inside the clustering zooms, so the chosen pin is visible on its own.
      map.flyTo([lat, lon], Math.max(zoom ?? map.getZoom(), CLUSTER_UNTIL_ZOOM), { duration: 0.6 });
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
      const margin = 48;
      const inside = point.x >= margin && point.x <= visibleW - margin && point.y >= margin + 30 && point.y <= visibleH - margin;
      if (!inside) map.panBy([point.x - visibleW / 2, point.y - visibleH / 2], { animate: true });
    },
  };
}
