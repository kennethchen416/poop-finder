// leaflet.markercluster is an older plugin that expects Leaflet as a global `L`.
// Importing this module first makes that true for the import that follows it.
import L from 'leaflet';

globalThis.L = L;
export default L;
