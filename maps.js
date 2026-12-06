/* RouteXpress – integração com o Google Maps
   1) Em console.cloud.google.com, ative "Maps JavaScript API" e "Routes API" e crie uma chave.
   2) Cole a chave abaixo (e restrinja-a ao seu domínio em "Restrições de aplicativo").
   Usado em: dashboard.html (frota) e roteirizacao.html (rota otimizada). */
const GOOGLE_MAPS_API_KEY = "SUA_CHAVE_AQUI";

const mapEl = document.getElementById("map");
const aviso = (html) => { if (mapEl) mapEl.innerHTML = `<div class="map-msg"><p>${html}</p></div>`; };
window.gm_authFailure = () => aviso("O Google Maps recusou a chave. Confira a chave e as APIs ativadas em <code>maps.js</code>.");

if (mapEl) {
  if (GOOGLE_MAPS_API_KEY === "SUA_CHAVE_AQUI") {
    aviso("Cole sua chave da API do Google Maps em <code>maps.js</code> para exibir o mapa.");
  } else {
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?key=${GOOGLE_MAPS_API_KEY}&v=weekly&loading=async&callback=initMap`;
    s.async = true;
    document.head.appendChild(s);
  }
}

async function initMap() {
  const { Map, InfoWindow } = await google.maps.importLibrary("maps");
  const { AdvancedMarkerElement, PinElement } = await google.maps.importLibrary("marker");
  const map = new Map(mapEl, {
    center: { lat: -23.55, lng: -46.63 }, zoom: 11,
    mapId: "DEMO_MAP_ID", // troque pelo ID de um mapa seu, se quiser estilo próprio
    disableDefaultUI: true, zoomControl: true,
  });
  if (document.body.dataset.page === "dashboard") frota(map, InfoWindow, AdvancedMarkerElement, PinElement);
  if (document.body.dataset.page === "rota") rota(map);
}
window.initMap = initMap;

/* Dashboard: posição das entregas em andamento (coordenadas de exemplo) */
function frota(map, InfoWindow, Marker, Pin) {
  const entregas = [
    { id: "#RX772", motorista: "Marcos Silva", destino: "São Paulo, SP", pos: { lat: -23.5505, lng: -46.6333 }, atrasado: false },
    { id: "#RX768", motorista: "Ricardo Lima", destino: "Curitiba, PR", pos: { lat: -25.4284, lng: -49.2733 }, atrasado: true },
    { id: "#RX765", motorista: "Ana Paula", destino: "Rio de Janeiro, RJ", pos: { lat: -22.9068, lng: -43.1729 }, atrasado: false },
  ];
  const bounds = new google.maps.LatLngBounds();
  const info = new InfoWindow();
  entregas.forEach((e) => {
    const pin = new Pin({ background: e.atrasado ? "#d7586d" : "#8c52ff", borderColor: "#ffffff", glyphColor: "#ffffff" });
    const m = new Marker({ map, position: e.pos, content: pin.element, title: `${e.id} – ${e.motorista}` });
    m.addEventListener("gmp-click", () => {
      info.setContent(`<b>${e.id}</b><br>${e.motorista}<br>${e.destino}<br>${e.atrasado ? "Atrasado" : "Em rota"}`);
      info.open(map, m);
    });
    bounds.extend(e.pos);
  });
  map.fitBounds(bounds, 48);
}

/* Roteirização: rota otimizada saindo e voltando ao centro de distribuição (coordenadas de exemplo em São Paulo) */
async function rota(map) {
  const { Route } = await google.maps.importLibrary("routes");
  const centro = { lat: -23.5266, lng: -46.6667 };
  const paradas = [{ lat: -23.5415, lng: -46.6291 }, { lat: -23.5632, lng: -46.6544 }]; // Mercado Central, Farmácia Viva
  const lista = document.querySelector(".stop").parentElement;
  const itens = [...lista.querySelectorAll(".stop")];
  const rs = document.querySelector(".rs");
  const dist = document.getElementById("rs-dist"), tempo = document.getElementById("rs-tempo");
  let desenhos = [];

  async function calcular() {
    rs.querySelector(".rs-erro")?.remove();
    try {
      const { routes } = await Route.computeRoutes({
        origin: centro, destination: centro, intermediates: paradas,
        travelMode: "DRIVING", routingPreference: "TRAFFIC_AWARE", optimizeWaypointOrder: true,
        fields: ["path", "legs", "viewport", "distanceMeters", "durationMillis", "optimizedIntermediateWaypointIndices"],
      });
      const r = routes[0];
      desenhos.forEach((d) => d.setMap(null));
      desenhos = [...r.createPolylines(), ...(await r.createWaypointAdvancedMarkers())];
      desenhos.forEach((d) => d.setMap(map));
      map.fitBounds(r.viewport, 40);

      dist.textContent = (r.distanceMeters / 1000).toFixed(1).replace(".", ",") + " km";
      const min = Math.round(r.durationMillis / 60000);
      tempo.textContent = min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")} min` : `${min} min`;

      (r.optimizedIntermediateWaypointIndices || paradas.map((_, i) => i)).forEach((idx) => lista.appendChild(itens[idx + 1]));
      lista.querySelectorAll(".n").forEach((n, i) => (n.textContent = i + 1));
    } catch (e) {
      console.error(e);
      rs.insertAdjacentHTML("beforeend", `<p class="rs-erro" style="color:var(--a)">Não foi possível calcular. Verifique se a Routes API está ativada.</p>`);
    }
  }
  document.getElementById("calcular").addEventListener("click", calcular);
  calcular();
}
