// ======================================
// 店舗データ
// ======================================
window.allPoints = [];

let activeInfoWindow = null;
let canvasOverlay = null;


// ======================================
// Google Maps 初期化完了後
// ======================================
window.addEventListener("mapReady", async () => {

  // ======================================
  // Canvas Overlay
  // ======================================
  class StoreCanvasOverlay extends google.maps.OverlayView {

    constructor(features) {
      super();

      this.features = features;
      this.canvas = null;
      this.ctx = null;
      this.hitPoints = [];
      this.drawScheduled = false;
      this.frameId = null;

      this.setMap(window.map);
    }


    // --------------------------------------
    // Canvas生成
    // --------------------------------------
    onAdd() {

      this.canvas = document.createElement("canvas");

      Object.assign(this.canvas.style, {
        position: "absolute",
        left: "0",
        top: "0",
        pointerEvents: "none"
      });

      this.ctx = this.canvas.getContext("2d");

      // 描画専用ペイン
      this.getPanes().overlayLayer.appendChild(this.canvas);

      // 地図クリックで店舗判定
      this.clickListener = map.addListener("click", e => {
        this.handleClick(e);
      });

      // マウス移動でカーソル変更
      this.mouseMoveListener = map.addListener("mousemove", e => {
        this.handleMouseMove(e);
      });
    }


    // --------------------------------------
    // Canvas描画
    // --------------------------------------
    draw() {

      if (this.drawScheduled) return;

      this.drawScheduled = true;

      this.frameId = requestAnimationFrame(() => {

        this.drawScheduled = false;

        if (!this.canvas) return;

        const projection = this.getProjection();
        const bounds = map.getBounds();

        if (!projection || !bounds) return;

        const mapDiv = map.getDiv();

        const width = mapDiv.clientWidth;
        const height = mapDiv.clientHeight;

        const dpr = window.devicePixelRatio || 1;

        // Canvasの左上位置を地図の左上に合わせる
        const topLeft = projection.fromLatLngToDivPixel(
          projection.fromContainerPixelToLatLng(
          new google.maps.Point(0, 0)
          )
        );

        if (!topLeft) return;

        this.canvas.style.left = topLeft.x + "px";
        this.canvas.style.top = topLeft.y + "px";

        this.canvas.width = Math.round(width * dpr);
        this.canvas.height = Math.round(height * dpr);

        this.canvas.style.width = width + "px";
        this.canvas.style.height = height + "px";

        const ctx = this.ctx;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, width, height);

        const zoom = map.getZoom();

        const radius =
          zoom < 8 ? 12 :
          zoom < 12 ? 15 :
          18;

        this.hitPoints = [];

        // 表示範囲内の店舗だけ描画
        this.features.forEach(f => {

          const [lng, lat] = f.geometry.coordinates;

          const latLng = new google.maps.LatLng(lat, lng);

          if (!bounds.contains(latLng)) return;

          const point = projection.fromLatLngToContainerPixel(latLng);

          if (!point) return;

          const x = point.x;
          const y = point.y;

          // 白い縁取り
          ctx.beginPath();
          ctx.arc(x, y, radius + 2, 0, Math.PI * 2);
          ctx.fillStyle = "#ffffff";
          ctx.fill();

          // 緑丸
          ctx.beginPath();
          ctx.arc(x, y, radius, 0, Math.PI * 2);
          ctx.fillStyle = "#1e8e3e";
          ctx.fill();

          // 店舗番号
          ctx.fillStyle = "#ffffff";
          ctx.font = `bold ${zoom < 10 ? 11 : 13}px Arial`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";

          ctx.fillText(
            String(f.properties.no),
            x,
            y
          );

          // 店舗名
          if (zoom >= 13) {

            const name = f.properties.name || "";

            ctx.font = "bold 12px Arial";
            ctx.textAlign = "center";
            ctx.textBaseline = "top";

            ctx.lineWidth = 3;
            ctx.strokeStyle = "#ffffff";
            ctx.fillStyle = "#202124";

            ctx.strokeText(name, x, y + radius + 5);
            ctx.fillText(name, x, y + radius + 5);
          }

          // クリック判定用
          this.hitPoints.push({
            x,
            y,
            radius,
            feature: f
          });
        });
      });
    }


    // --------------------------------------
    // 店舗クリック判定
    // --------------------------------------
    handleClick(e) {

      if (!e.latLng) return;

      const projection = this.getProjection();
      if (!projection) return;

      const point = projection.fromLatLngToContainerPixel(e.latLng);

      if (!point) return;

      for (let i = this.hitPoints.length - 1; i >= 0; i--) {

        const p = this.hitPoints[i];

        const dx = point.x - p.x;
        const dy = point.y - p.y;

        if (dx * dx + dy * dy <= p.radius * p.radius) {

          showPopup(p.feature);
          return;
        }
      }
    }


    // --------------------------------------
    // カーソル変更
    // --------------------------------------
    handleMouseMove(e) {

      if (!e.latLng) return;

      const projection = this.getProjection();
      if (!projection) return;

      const point = projection.fromLatLngToContainerPixel(e.latLng);

      if (!point) return;

      const hit = this.hitPoints.some(p => {

        const dx = point.x - p.x;
        const dy = point.y - p.y;

        return dx * dx + dy * dy <= p.radius * p.radius;
      });

      map.getDiv().style.cursor = hit ? "pointer" : "";
    }


    // --------------------------------------
    // Overlay削除
    // --------------------------------------
    onRemove() {

      if (this.frameId !== null) {
        cancelAnimationFrame(this.frameId);
      }

      if (this.clickListener) {
        google.maps.event.removeListener(this.clickListener);
      }

      if (this.mouseMoveListener) {
        google.maps.event.removeListener(this.mouseMoveListener);
      }

      if (this.canvas) {
        this.canvas.remove();
        this.canvas = null;
      }

      this.hitPoints = [];
    }
  }


  // ======================================
  // GeoJSON読み込み
  // ======================================
  try {

    const res = await fetch("famimaPeregrination.geojson");

    if (!res.ok) {
      throw new Error(`GeoJSON取得失敗: ${res.status}`);
    }

    const json = await res.json();

    window.allPoints = json.features || [];

    // Canvas Overlay作成
    canvasOverlay = new StoreCanvasOverlay(allPoints);

    // 店舗データ読み込み完了
    document.dispatchEvent(new Event("pointsLoaded"));

  } catch (err) {

    console.error("店舗データの読み込みに失敗しました", err);

  }
});


// ======================================
// 共通ポップアップ
// ======================================
window.showPopup = function(feature) {

  const name = feature.properties.name || "";
  const rename = feature.properties.rename?.trim() || "";
  const address = feature.properties.address || "";
  const date = feature.properties.date || "";
  const no = feature.properties.no;

  const [lng, lat] = feature.geometry.coordinates;

  // HTMLエスケープ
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

  activeInfoWindow.open({ map });
};