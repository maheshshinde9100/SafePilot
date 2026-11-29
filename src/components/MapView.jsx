import { MapContainer, TileLayer, CircleMarker, Polyline, Tooltip } from "react-leaflet";
import "leaflet/dist/leaflet.css";

export default function MapView({ path = [], current = { lat: 19.076, lng: 72.8777 }, height = 420 }) {
  const center = current || path[0] || { lat: 19.076, lng: 72.8777 };

  return (
    <div className="overflow-hidden rounded-md border border-line" style={{ height }}>
      <MapContainer center={center} zoom={13} style={{ height: "100%", width: "100%" }}>
        <TileLayer
          url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>'
        />
        {path.length > 1 && <Polyline positions={path} pathOptions={{ color: "#9fa3fc", weight: 2 }} />}
        <CircleMarker
          center={[center.lat, center.lng]}
          radius={6}
          pathOptions={{ color: "#9fa3fc", fillColor: "#3444da", fillOpacity: 1, weight: 2 }}
        >
          <Tooltip direction="top" offset={[0, -8]} opacity={1} permanent>
            Vehicle
          </Tooltip>
        </CircleMarker>
      </MapContainer>
    </div>
  );
}