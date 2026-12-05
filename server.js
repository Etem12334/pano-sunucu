const WebSocket = require("ws");
const wss = new WebSocket.Server({ port: process.env.PORT || 8080 });

const odalar = {}; // kod -> { hoca, devre, sure, sayi, basladi, sira, oyuncular: {ad: ws} }

function yolla(ws, obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}
function herkese(oda, obj) {
  yolla(oda.hoca, obj);
  Object.values(oda.oyuncular).forEach((o) => yolla(o, obj));
}
function yeniKod() {
  let k;
  do { k = String(Math.floor(1000 + Math.random() * 9000)); } while (odalar[k]);
  return k;
}

wss.on("connection", (ws) => {
  ws.on("message", (data) => {
    let m;
    try { m = JSON.parse(data.toString()); } catch (e) { return; }

    // ---- HOCA: oda kur ----
    if (m.tip === "hoca_ol") {
      const kod = yeniKod();
      odalar[kod] = { hoca: ws, devre: m.devre, sure: m.sure, sayi: m.sayi,
                      basladi: false, sira: 0, oyuncular: {} };
      ws.oda = kod; ws.rol = "hoca";
      yolla(ws, { tip: "oda", oda: kod, devre: m.devre, sure: m.sure, sayi: m.sayi });
    }

    // ---- OGRENCI: odaya katil ----
    else if (m.tip === "katil") {
      const oda = odalar[m.oda];
      if (!oda) return yolla(ws, { tip: "hata", veri: "Oda bulunamadı" });
      if (oda.basladi) return yolla(ws, { tip: "hata", veri: "Yarışma başladı" });
      if (oda.oyuncular[m.ad]) return yolla(ws, { tip: "hata", veri: "Bu ad alınmış" });
      if (Object.keys(oda.oyuncular).length >= oda.sayi)
        return yolla(ws, { tip: "hata", veri: "Oda dolu" });
      oda.oyuncular[m.ad] = ws; ws.oda = m.oda; ws.ad = m.ad; ws.rol = "oyuncu";
      yolla(ws, { tip: "katildi", oda: m.oda, devre: oda.devre, sure: oda.sure, sayi: oda.sayi });
      yolla(oda.hoca, { tip: "oyuncu", ad: m.ad, sayi: Object.keys(oda.oyuncular).length });
    }

    // ---- HOCA: yarisma basla ----
    else if (m.tip === "basla" && ws.rol === "hoca") {
      const oda = odalar[ws.oda];
      if (!oda) return;
      oda.basladi = true;
      herkese(oda, { tip: "basla", devre: oda.devre, sure: oda.sure });
    }

    // ---- OGRENCI: pano durumu (hocaya gider, canli izleme icin) ----
    else if (m.tip === "durum" && ws.rol === "oyuncu") {
      const oda = odalar[ws.oda];
      if (oda) yolla(oda.hoca, { tip: "durum", ad: ws.ad, sayi: m.sayi, veri: m.veri });
    }

    // ---- OGRENCI: "devrem bitti" (hoca onaylayacak) ----
    else if (m.tip === "bitirdim" && ws.rol === "oyuncu") {
      const oda = odalar[ws.oda];
      if (!oda || ws.bitti) return;
      yolla(oda.hoca, { tip: "bitirdim", ad: ws.ad });
    }

    // ---- HOCA: onayla -> siralamaya girer ----
    else if (m.tip === "onayla" && ws.rol === "hoca") {
      const oda = odalar[ws.oda];
      if (!oda) return;
      const o = oda.oyuncular[m.ad];
      if (!o || o.bitti) return;
      o.bitti = true;
      oda.sira++;
      herkese(oda, { tip: "bitti", ad: m.ad, sira: oda.sira });
    }

    // ---- HOCA: reddet -> ogrenci devam eder ----
    else if (m.tip === "reddet" && ws.rol === "hoca") {
      const oda = odalar[ws.oda];
      if (!oda) return;
      yolla(oda.oyuncular[m.ad], { tip: "red", ad: m.ad });
    }
  });

  ws.on("close", () => {
    const oda = odalar[ws.oda];
    if (!oda) return;
    if (ws.rol === "hoca") {
      herkese(oda, { tip: "hata", veri: "Hoca ayrıldı" });
      delete odalar[ws.oda];
    } else if (ws.rol === "oyuncu") {
      delete oda.oyuncular[ws.ad];
      yolla(oda.hoca, { tip: "cikti", ad: ws.ad, sayi: Object.keys(oda.oyuncular).length });
    }
  });
});

console.log("Sunucu çalışıyor");
