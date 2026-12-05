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

    if (m.tip === "hoca_ol") {
      const kod = yeniKod();
      odalar[kod] = { hoca: ws, devre: m.devre, sure: m.sure, sayi: m.sayi,
                      basladi: false, sira: 0, oyuncular: {} };
      ws.oda = kod; ws.rol = "hoca";
      yolla(ws, { tip: "oda", oda: kod, devre: m.devre, sure: m.sure, sayi: m.sayi });
    }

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

    else if (m.tip === "basla" && ws.rol === "hoca") {
      const oda = odalar[ws.oda];
      if (!oda) return;
      oda.basladi = true;
      herkese(oda, { tip: "basla", devre: oda.devre, sure: oda.sure });
    }

    else if (m.tip === "durum" && ws.rol === "oyuncu") {
      const oda = odalar[ws.oda];
      if (oda) yolla(oda.hoca, { tip: "durum", ad: ws.ad, veri: m.veri });
    }

    else if (m.tip === "bitti" && ws.rol === "oyuncu") {
      const oda = odalar[ws.oda];
      if (!oda || ws.bitti) return;
      ws.bitti = true;
      oda.sira++;
      herkese(oda, { tip: "bitti", ad: ws.ad, sira: oda.sira });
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
