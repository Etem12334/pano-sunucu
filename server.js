const WebSocket = require('ws');
const wss = new WebSocket.Server({ port: process.env.PORT || 8080 });

const odalar = {}; // kod -> oda

function kodUret() {
  let k;
  do { k = String(Math.floor(1000 + Math.random() * 9000)); } while (odalar[k]);
  return k;
}

function gonder(ws, obj) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

function herkeseGonder(oda, obj) {
  for (const o of Object.values(oda.oyuncular)) gonder(o.ws, obj);
  if (oda.hoca) gonder(oda.hoca, obj);
}

function listeObj(oda) {
  return Object.values(oda.oyuncular).map(o => ({
    id: o.id, ad: o.ad, durum: o.durum, sira: o.sira
  }));
}

function listeYolla(oda) {
  herkeseGonder(oda, { t: 'oyuncular', liste: listeObj(oda) });
}

wss.on('connection', (ws) => {
  ws.id = Math.random().toString(36).slice(2, 8);

  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }

    // HOCA: oda kur
    if (m.t === 'oda_kur') {
      const kod = kodUret();
      odalar[kod] = {
        kod, hoca: ws, devre: m.devre, sure: m.sure, max: m.max,
        oyuncular: {}, basladi: false, bitis: 0, kabulSayac: 0
      };
      ws.oda = kod; ws.rol = 'hoca';
      gonder(ws, { t: 'oda_hazir', kod });
      return;
    }

    // OGRENCI: katil
    if (m.t === 'katil') {
      const oda = odalar[m.kod];
      if (!oda) return gonder(ws, { t: 'hata', mesaj: 'Oda bulunamadı' });
      if (Object.keys(oda.oyuncular).length >= oda.max)
        return gonder(ws, { t: 'hata', mesaj: 'Oda dolu' });
      ws.oda = m.kod; ws.rol = 'ogrenci';
      oda.oyuncular[ws.id] = { id: ws.id, ad: m.ad, ws, durum: 'bekliyor', sira: 0, veri: '' };
      gonder(ws, { t: 'katildi', id: ws.id, devre: oda.devre, sure: oda.sure });
      listeYolla(oda);
      return;
    }

    const oda = odalar[ws.oda];
    if (!oda) return;

    // HOCA: baslat
    if (m.t === 'baslat' && ws.rol === 'hoca') {
      oda.basladi = true;
      oda.bitis = Date.now() + oda.sure * 1000;
      for (const o of Object.values(oda.oyuncular)) o.durum = 'calisiyor';
      herkeseGonder(oda, { t: 'basla', devre: oda.devre, bitis: oda.bitis, simdi: Date.now() });
      listeYolla(oda);
      return;
    }

    // OGRENCI: durum (kablolar vs.)
    if (m.t === 'durum' && ws.rol === 'ogrenci') {
      const o = oda.oyuncular[ws.id];
      o.veri = m.veri;
      herkeseGonder(oda, { t: 'durum', id: ws.id, veri: m.veri });
      return;
    }

    // OGRENCI: bitti
    if (m.t === 'bitti' && ws.rol === 'ogrenci') {
      const o = oda.oyuncular[ws.id];
      if (!oda.basladi || Date.now() > oda.bitis) return;
      if (o.durum !== 'calisiyor' && o.durum !== 'reddedildi') return;
      o.durum = 'bitti_bekliyor';
      listeYolla(oda);
      return;
    }

    // HOCA: kabul / red
    if ((m.t === 'kabul' || m.t === 'red') && ws.rol === 'hoca') {
      const o = oda.oyuncular[m.id];
      if (!o || o.durum !== 'bitti_bekliyor') return;
      if (m.t === 'kabul') {
        oda.kabulSayac++;
        o.sira = oda.kabulSayac;
        o.durum = 'onaylandi';
      } else {
        o.durum = 'reddedildi';
      }
      listeYolla(oda);
      return;
    }
  });

  ws.on('close', () => {
    const oda = odalar[ws.oda];
    if (!oda) return;
    if (ws.rol === 'ogrenci' && oda.oyuncular[ws.id]) {
      oda.oyuncular[ws.id].durum = 'koptu';
      listeYolla(oda);
    }
  });
});

console.log('Sunucu çalışıyor');