# ATEN VK2200 Control Panel

Web app sederhana untuk kontrol Relay, I/O, Serial (RS-485/422/232), dan Barrier Gate
pada ATEN VK2200 lewat browser — backend Node.js yang SSH ke controller.

## Cara Menjalankan

### 1. Install Node.js
Kalau belum ada, download di https://nodejs.org (pilih versi LTS).

### 2. Buka folder ini di terminal
```bash
cd aten-control
```

### 3. Install dependencies
```bash
npm install
```

### 4. Cek konfigurasi
Buka file `config.js`, pastikan IP, username, password sesuai device kamu:
```js
module.exports = {
  host: '192.168.1.111',
  port: 22,
  username: 'Novarion1',
  password: 'Novarian1',
  webPort: 3000,
  responseTimeout: 800
};
```

### 5. Jalankan server
```bash
node server.js
```

Kalau berhasil, muncul:
```
===========================================
  ATEN VK2200 Control Panel
  Buka browser: http://localhost:3000
===========================================
```

### 6. Buka browser
```
http://localhost:3000
```

---

## Fitur

- **Relay (8 channel)** — ON/OFF/Read tiap port
- **I/O (8 channel)** — Open/Close/Read + set mode (Dry/VDC/Dout)
- **Barrier Gate Control** — tombol UP/DOWN siap pakai (hex preset PK-20)
- **Serial Port (P01-P08)** — kirim command ASCII/HEX, config baud & tipe (485/422/232), sendack
- **Raw Terminal** — kirim command bebas langsung ke device (`help`, `info`, `status`, dll)

---

## Troubleshooting

**"SSH belum terkoneksi ke ATEN"**
- Pastikan laptop satu network dengan controller (cek bisa ping `192.168.1.111`)
- Cek username/password di `config.js`
- Lihat log di terminal tempat `node server.js` jalan — ada detail error SSH

**Indikator merah di pojok kanan atas (disconnected)**
- Server otomatis coba reconnect tiap 3 detik
- Cek device tidak sedang dipakai session SSH lain (PuTTY dll) yang bisa bikin konflik

**Response serial tidak sesuai / kosong**
- Pastikan port sudah dikonfigurasi: gunakan tombol "Apply Config" di section Serial
- Cek wiring D+/D- dan baud rate sesuai device target

**Mau ganti hex command Barrier UP/DOWN**
- Edit di `server.js`, bagian `app.post('/api/barrier', ...)`, variable `presets`
