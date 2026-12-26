window.allPoints = [];
window.storeMarkers = [];

let activeInfoWindow = null;

// --------------------------------------
// GeoJSON読み込み
// --------------------------------------
window.addEventListener("mapReady", async () => {

  try {
    const res = await fetch("famimaPeregrination.geojson");

    if (!res.ok) {
      throw new Error(`GeoJSON取得失敗: ${res.status}`);
    }

    const json = await res.json();
    window.allPoints = json.features || [];

    // マーカー作成
    allPoints.forEach(f => {

      const [lng, lat] = f.geometry.coordinates;

      const marker = new google.maps.Marker({
        position: { lat, lng },
        map: map,

        label: {
          text: String(f.properties.no),
          color: "#ffffff",
          fontSize: "11px",
          fontWeight: "bold"
        },

        icon: {
          path: google.maps.SymbolPath.CIRCLE,
          fillColor: "#1e8e3e",
          fillOpacity: 1,
          strokeColor: "#ffffff",
          strokeWeight: 2,
          scale: 15
        },

        title: f.properties.name || ""
      });

      marker.addListener("click", () => {
        showPopup(f, marker);
      });

      storeMarkers.push({
        marker,
        feature: f
      });
    });

    // 店舗データ読み込み完了
    document.dispatchEvent(new Event("pointsLoaded"));

  } catch (err) {
    console.error("店舗データの読み込みに失敗しました", err);
  }

});


// --------------------------------------
// 共通ポップアップ
// --------------------------------------
window.showPopup = function(feature, marker = null) {

  const name = feature.properties.name || "";
  const rename = feature.properties.rename?.trim() || "";
  const address = feature.properties.address || "";
  const date = feature.properties.date || "";
  const no = feature.properties.no;

  const [lng, lat] = feature.geometry.coordinates;

  // HTMLに埋め込む文字列を安全に処理
  const escapeHTML = value =>
    String(value).replace(/[&<>"']/g, c => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[c]);

  const content = `
    <div style="
      background:#fff;
      border-radius:14px;
      border:1.5px solid #dcdcdc;
      box-shadow:0 4px 16px rgba(0,0,0,0.18);
      font-size:13px;
      line-height:1.45;
      overflow:hidden;
      max-width:90vw;
    ">

      <div style="
        background:linear-gradient(135deg,#66bb6a,#43a047);
        padding:8px 12px;
        color:#fff;
        font-size:15px;
        font-weight:700;
      ">
        ${escapeHTML(name)}

        ${rename ? `
          <div style="font-size:11px;opacity:0.85;">
            ${escapeHTML(rename)}
          </div>
        ` : ""}
      </div>

      <div style="padding:10px 12px;">

        <div style="
          display:flex;
          gap:12px;
          color:#777;
          font-size:11px;
          margin-bottom:6px;
        ">
          <span>#${escapeHTML(no)}</span>
          <span style="color:#1e88e5;">
            ${escapeHTML(date)}
          </span>
        </div>

        <div style="color:#666;font-size:12px;">
          ${escapeHTML(address)}
        </div>

      </div>
    </div>
  `;

  if (activeInfoWindow) {
    activeInfoWindow.close();
  }

  activeInfoWindow = new google.maps.InfoWindow({
    content,
    position: { lat, lng },
    maxWidth: 360
  });

  if (marker) {
    activeInfoWindow.open({
      map,
      anchor: marker
    });
  } else {
    activeInfoWindow.open({ map });
  }
};