// --------------------------------------
// Google Maps 初期化
// --------------------------------------
window.initMap = function () {

  window.map = new google.maps.Map(
    document.getElementById("map"),
    {
      center: {
        lat: 35.0,
        lng: 135.7
      },
      zoom: 6,
      mapTypeId: "roadmap",
      mapTypeControl: false,
      streetViewControl: false,
      fullscreenControl: false,
      gestureHandling: "greedy"
    }
  );

  // 地図初期化完了を通知
  window.dispatchEvent(new Event("mapReady"));
};


// --------------------------------------
// 現在地ボタン
// --------------------------------------
document.getElementById("locateBtn").onclick = () => {

  if (!navigator.geolocation) {
    alert("現在地取得がサポートされていません");
    return;
  }

  navigator.geolocation.getCurrentPosition(
    pos => {

      const { latitude, longitude } = pos.coords;

      map.panTo({
        lat: latitude,
        lng: longitude
      });

      map.setZoom(15);

    },
    err => {
      alert("現在地を取得できませんでした");
      console.error(err);
    },
    {
      enableHighAccuracy: true,
      timeout: 10000
    }
  );
};