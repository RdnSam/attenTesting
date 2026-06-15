// ============================================
// KONFIGURASI KONEKSI ATEN VK2200
// Edit sesuai device kamu
// ============================================
module.exports = {
  host: '192.168.1.111',
  port: 22,
  username: 'Novarion1',
  password: 'Novarion1',

  // Port HTTP untuk web app ini (akses via http://localhost:3000)
  webPort: 3001,

  // Berapa lama (ms) menunggu output device sebelum dianggap "selesai"
  // Kalau respon device suka kepotong, naikkan angka ini
  responseTimeout: 800
};
