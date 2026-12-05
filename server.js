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
// ad icinde : ; | # olmasin (listeler bu karakterlerle ayriliyor)
function temizAd(s) {
  return String(s || "").replace(/[:;|#]/g, "").trim().slice(0, 14);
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
      const ad = temizAd(m.ad);
      const oda = odalar[m.oda];
      if (!oda) return yolla(ws, { tip: "hata", veri: "Oda bulunamadı" });
      if (!ad) return yolla(ws, { tip: "hata", veri: "Adını yaz" });
      if (oda.basladi) return yolla(ws, { tip: "hata", veri: "Yarışma başladı" });
      if (oda.oyuncular[ad]) return yolla(ws, { tip: "hata", veri: "Bu ad alınmış" });
      if (Object.keys(oda.oyuncular).length >= oda.sayi)
        return yolla(ws, { tip: "hata", veri: "Oda dolu" });
      oda.oyuncular[ad] = ws; ws.oda = m.oda; ws.ad = ad; ws.rol = "oyuncu";
      yolla(ws, { tip: "katildi", oda: m.oda, devre: oda.devre, sure: oda.sure, sayi: oda.sayi });
      yolla(oda.hoca, { tip: "oyuncu", ad: ad, sayi: Object.keys(oda.oyuncular).length });
    }

    // ---- HOCA: yarisma basla ----
    else if (m.tip === "basla" && ws.rol === "hoca") {
      const oda = odalar[ws.oda];
      if (!oda) return;
      oda.basladi = true;
      herkese(oda, { tip: "basla", devre: oda.devre, sure: oda.sure });
    }

    // ---- OGRENCI: pano durumu -> hocaya ve onu izleyen (bitirmis) ogrencilere ----
    else if (m.tip === "durum" && ws.rol === "oyuncu") {
      const oda = odalar[ws.oda];
      if (!oda) return;
      ws.son = { sayi: m.sayi, veri: m.veri };
      yolla(oda.hoca, { tip: "durum", ad: ws.ad, sayi: m.sayi, veri: m.veri });
      Object.values(oda.oyuncular).forEach((o) => {
        if (o !== ws && o.izle === ws.ad)
          yolla(o, { tip: "izle_durum", ad: ws.ad, sayi: m.sayi, veri: m.veri });
      });
    }

    // ---- OGRENCI: "devrem bitti" (hoca onaylayacak) ----
    else if (m.tip === "bitirdim" && ws.rol === "oyuncu") {
      const oda = odalar[ws.oda];
      if (!oda || ws.bitti) return;
      yolla(oda.hoca, { tip: "bitirdim", ad: ws.ad });
    }

    // ---- HOCA: "calismayi goster" iste ----
    else if (m.tip === "goster" && ws.rol === "hoca") {
      const oda = odalar[ws.oda];
      if (!oda) return;
      yolla(oda.oyuncular[m.ad], { tip: "goster", ad: m.ad });
    }

    // ---- HOCA: onayla -> siralamaya girer ----
    else if (m.tip === "onayla" && ws.rol === "hoca") {
      const oda = odalar[ws.oda];
      if (!oda) return;
      const o = oda.oyuncular[m.ad];
      if (!o || o.bitti) return;
      o.bitti = true;
      oda.sira++;
      o.sira = oda.sira;
      herkese(oda, { tip: "bitti", ad: m.ad, sira: oda.sira });
    }

    // ---- HOCA: reddet -> ogrenci devam eder ----
    else if (m.tip === "reddet" && ws.rol === "hoca") {
      const oda = odalar[ws.oda];
      if (!oda) return;
      yolla(oda.oyuncular[m.ad], { tip: "red", ad: m.ad });
    }

    // ---- BITIREN OGRENCI: baska ogrencinin panosunu izle (ad bos = izlemeyi birak) ----
    else if (m.tip === "izle" && ws.rol === "oyuncu" && ws.bitti) {
      const oda = odalar[ws.oda];
      if (!oda) return;
      ws.izle = m.ad ? m.ad : null;
      if (ws.izle) {
        const h = oda.oyuncular[ws.izle];
        if (h && h.son)
          yolla(ws, { tip: "izle_durum", ad: ws.izle, sayi: h.son.sayi, veri: h.son.veri });
      }
    }

    // ---- BITIREN OGRENCI: oyuncu listesi (ad:yuzde:sira;...) ----
    else if (m.tip === "liste" && ws.rol === "oyuncu" && ws.bitti) {
      const oda = odalar[ws.oda];
      if (!oda) return;
      const veri = Object.values(oda.oyuncular)
        .map((o) => o.ad + ":" + ((o.son && o.son.sayi) || 0) + ":" + (o.sira || 0))
        .join(";");
      yolla(ws, { tip: "liste", veri: veri });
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
