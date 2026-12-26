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

  // --------------------------------------
  // 表示設定
  // --------------------------------------
  const LABEL_MIN_ZOOM = 13;
  const GRID_SIZE = 100;
  const DENSITY_RADIUS = 100;

  // --------------------------------------
  // HTMLエスケープ
  // --------------------------------------
  function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[c]);
  }

  // --------------------------------------
  // 矩形の重なり判定
  // --------------------------------------
  function overlaps(a, b) {
    return !(
      a.right <= b.left ||
      a.left >= b.right ||
      a.bottom <= b.top ||
      a.top >= b.bottom
    );
  }

  // --------------------------------------
  // ラベルとピンの重なり判定
  // --------------------------------------
  function overlapsPin(box, pin) {
    const closestX = Math.max(
      box.left,
      Math.min(pin.x, box.right)
    );

    const closestY = Math.max(
      box.top,
      Math.min(pin.y, box.bottom)
    );

    const dx = pin.x - closestX;
    const dy = pin.y - closestY;

    return dx * dx + dy * dy <= (pin.radius + 2) ** 2;
  }

  // --------------------------------------
  // 空間グリッド
  // --------------------------------------
  class SpatialGrid {

    constructor(size = GRID_SIZE) {
      this.size = size;
      this.cells = new Map();
    }

    key(gx, gy) {
      return `${gx},${gy}`;
    }

    add(point) {
      const gx = Math.floor(point.x / this.size);
      const gy = Math.floor(point.y / this.size);
      const key = this.key(gx, gy);

      if (!this.cells.has(key)) {
        this.cells.set(key, []);
      }

      this.cells.get(key).push(point);
    }

    query(x, y, radius) {
      const result = [];

      const minX = Math.floor((x - radius) / this.size);
      const maxX = Math.floor((x + radius) / this.size);
      const minY = Math.floor((y - radius) / this.size);
      const maxY = Math.floor((y + radius) / this.size);

      for (let gx = minX; gx <= maxX; gx++) {
        for (let gy = minY; gy <= maxY; gy++) {
          const cell = this.cells.get(this.key(gx, gy));

          if (cell) {
            result.push(...cell);
          }
        }
      }

      return result;
    }
  }

  // --------------------------------------
  // 密集度から店名表示ズームを決定
  // --------------------------------------
  function getLabelZoom(point, grid) {

    let nearby = 0;

    const candidates = grid.query(
      point.x,
      point.y,
      DENSITY_RADIUS
    );

    for (const p of candidates) {

      const dx = point.x - p.x;
      const dy = point.y - p.y;

      if (dx * dx + dy * dy <= DENSITY_RADIUS ** 2) {
        nearby++;
      }

      if (nearby >= 10) return 16;
    }

    if (nearby >= 5) return 14;

    return 13;
  }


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
      this.origin = { x: 0, y: 0 };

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

      this.getPanes().overlayLayer.appendChild(this.canvas);

      this.clickListener = map.addListener("click", e => {
        this.handleClick(e);
      });

      this.mouseMoveListener = map.addListener("mousemove", e => {
        this.handleMouseMove(e);
      });
    }

    // --------------------------------------
    // 描画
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

        if (!width || !height) return;

        const dpr = window.devicePixelRatio || 1;

        // 画面左上をOverlayの座標に変換
        const topLeftLatLng =
          projection.fromContainerPixelToLatLng(
            new google.maps.Point(0, 0)
          );

        const topLeft =
          projection.fromLatLngToDivPixel(topLeftLatLng);

        if (!topLeft) return;

        this.origin = {
          x: topLeft.x,
          y: topLeft.y
        };

        this.canvas.style.left = topLeft.x + "px";
        this.canvas.style.top = topLeft.y + "px";

        // サイズが変わったときだけCanvasをリサイズ
        const pixelWidth = Math.round(width * dpr);
        const pixelHeight = Math.round(height * dpr);

        if (
          this.canvas.width !== pixelWidth ||
          this.canvas.height !== pixelHeight
        ) {
          this.canvas.width = pixelWidth;
          this.canvas.height = pixelHeight;
        }

        this.canvas.style.width = width + "px";
        this.canvas.style.height = height + "px";

        const ctx = this.ctx;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, width, height);

        const zoom = map.getZoom() || 6;

        const radius =
          zoom < 8 ? 12 :
          zoom < 12 ? 15 :
          18;

        // ======================================
        // ① 表示範囲内の店舗座標を取得
        // ======================================
        const visiblePoints = [];
        const pinGrid = new SpatialGrid();

        for (const f of this.features) {

          if (!f.geometry?.coordinates) continue;

          const [lng, lat] = f.geometry.coordinates;

          const latLng = new google.maps.LatLng(lat, lng);

          if (!bounds.contains(latLng)) continue;

          const point =
            projection.fromLatLngToDivPixel(latLng);

          if (!point) continue;

          const x = point.x - this.origin.x;
          const y = point.y - this.origin.y;

          if (
            x < -150 ||
            y < -150 ||
            x > width + 150 ||
            y > height + 150
          ) {
            continue;
          }

          const p = {
            x,
            y,
            radius,
            feature: f
          };

          visiblePoints.push(p);
          pinGrid.add(p);
        }

        this.hitPoints = visiblePoints;

        // ======================================
        // ② 緑丸と通し番号を描画
        // ======================================
        for (const p of visiblePoints) {

          const { x, y } = p;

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

          // 通し番号
          ctx.fillStyle = "#ffffff";
          ctx.font = `bold ${zoom < 10 ? 11 : 13}px Arial`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";

          ctx.fillText(
            String(p.feature.properties.no),
            x,
            y
          );
        }

        // ======================================
        // ③ 店舗名を描画
        // ======================================
        if (zoom >= LABEL_MIN_ZOOM) {

          const labelGrid = new SpatialGrid();

          ctx.font = "bold 12px Arial";
          ctx.textAlign = "center";
          ctx.textBaseline = "top";

          for (const p of visiblePoints) {

            const labelZoom = getLabelZoom(p, pinGrid);

            if (zoom < labelZoom) continue;

            const name = p.feature.properties.name || "";

            if (!name) continue;

            const textWidth = ctx.measureText(name).width;
            const labelY = p.y + p.radius + 5;

            const box = {
              left: p.x - textWidth / 2 - 3,
              right: p.x + textWidth / 2 + 3,
              top: labelY - 2,
              bottom: labelY + 16
            };

            // --------------------------------------
            // 他のピンとの重なり
            // --------------------------------------
            const searchRadius =
              Math.max(textWidth / 2, 50) + radius + 10;

            const nearbyPins = pinGrid.query(
              p.x,
              labelY,
              searchRadius
            );

            if (
              nearbyPins.some(pin =>
                pin !== p && overlapsPin(box, pin)
              )
            ) {
              continue;
            }

            // --------------------------------------
            // 店舗名同士の重なり
            // --------------------------------------
            const nearbyLabels = labelGrid.query(
              p.x,
              labelY,
              Math.max(textWidth, 100)
            );

            if (
              nearbyLabels.some(label =>
                overlaps(box, label.box)
              )
            ) {
              continue;
            }

            // 店名を採用
            labelGrid.add({
              x: p.x,
              y: labelY,
              box
            });

            ctx.lineWidth = 3;
            ctx.strokeStyle = "#ffffff";
            ctx.fillStyle = "#202124";

            ctx.strokeText(name, p.x, labelY);
            ctx.fillText(name, p.x, labelY);
          }
        }
      });
    }

    // --------------------------------------
    // クリック判定
    // --------------------------------------
    handleClick(e) {

      if (!e.latLng) return;

      const projection = this.getProjection();
      if (!projection) return;

      const point =
        projection.fromLatLngToDivPixel(e.latLng);

      if (!point) return;

      const x = point.x - this.origin.x;
      const y = point.y - this.origin.y;

      // ピンをクリックしたか判定
      for (let i = this.hitPoints.length - 1; i >= 0; i--) {

        const p = this.hitPoints[i];

        const dx = x - p.x;
        const dy = y - p.y;

        if (dx * dx + dy * dy <= p.radius ** 2) {
          showPopup(p.feature);
          return;
        }
      }

      // ピン以外をクリックした場合は閉じる
      if (activeInfoWindow) {
        activeInfoWindow.close();
        activeInfoWindow = null;
      }
    }

    // --------------------------------------
    // カーソル変更
    // --------------------------------------
    handleMouseMove(e) {

      if (!e.latLng) return;

      const projection = this.getProjection();
      if (!projection) return;

      const point =
        projection.fromLatLngToDivPixel(e.latLng);

      if (!point) return;

      const x = point.x - this.origin.x;
      const y = point.y - this.origin.y;

      const hit = this.hitPoints.some(p => {

        const dx = x - p.x;
        const dy = y - p.y;

        return dx * dx + dy * dy <= p.radius ** 2;
      });

      map.getDiv().style.cursor = hit ? "pointer" : "";
    }

    // --------------------------------------
    // 削除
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

    canvasOverlay = new StoreCanvasOverlay(allPoints);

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
    String(value ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[c]);

  // --------------------------------------
  // ポップアップHTML
  // --------------------------------------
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

      <!-- 緑色ヘッダー -->
      <div style="
        background:linear-gradient(135deg,#66bb6a,#43a047);
        padding:8px 12px;
        color:#fff;
        font-size:15px;
        font-weight:700;
        display:flex;
        justify-content:space-between;
        align-items:center;
        gap:12px;
      ">

        <!-- 店舗名 -->
        <div style="
          flex:1;
          min-width:0;
        ">
          ${escapeHTML(name)}

          ${rename ? `
            <div style="
              font-size:11px;
              opacity:0.85;
            ">
              ${escapeHTML(rename)}
            </div>
          ` : ""}
        </div>

        <!-- 閉じるボタン -->
        <button
          type="button"
          class="popup-close"
          aria-label="閉じる"
          style="
            background:none;
            border:none;
            color:#fff;
            font-size:22px;
            line-height:1;
            cursor:pointer;
            padding:0 2px;
            flex-shrink:0;
          "
        >×</button>

      </div>

      <!-- 店舗情報 -->
      <div style="padding:10px 12px;">

        <!-- 通し番号・訪問日時 -->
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

        <!-- 住所 -->
        <div style="
          color:#666;
          font-size:12px;
        ">
          ${escapeHTML(address)}
        </div>

      </div>
    </div>
  `;

  // --------------------------------------
  // 既存ポップアップを閉じる
  // --------------------------------------
  if (activeInfoWindow) {
    activeInfoWindow.close();
  }

  // --------------------------------------
  // Google Maps InfoWindow
  // --------------------------------------
  const infoWindow = new google.maps.InfoWindow({
    content,
    position: { lat, lng },
    maxWidth: 360,
    headerDisabled: true
  });

  activeInfoWindow = infoWindow;

  // --------------------------------------
  // 閉じるボタンのイベント
  // --------------------------------------
  google.maps.event.addListenerOnce(
    infoWindow,
    "domready",
    () => {
      const container = infoWindow.getContent();

      // HTML文字列を渡しているため、
      // 表示中のポップアップからボタンを取得
      const closeBtn = document.querySelector(
        ".popup-close"
      );

      if (closeBtn) {
        closeBtn.onclick = () => {
          infoWindow.close();
        };
      }
    }
  );

  // --------------------------------------
  // ポップアップ表示
  // --------------------------------------
  infoWindow.open({ map });
};