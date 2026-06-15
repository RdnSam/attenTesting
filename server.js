const express = require('express');
const path = require('path');
const { Client } = require('ssh2');
const config = require('./config');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ============================================
// SSH CONNECTION (persistent shell session)
// ============================================
let sshConn = null;
let sshStream = null;
let sshReady = false;
let connecting = false;

// Queue supaya command tidak nyampur kalau dikirim bersamaan
let commandQueue = [];
let processingQueue = false;

function connectSSH() {
  if (connecting) return;
  connecting = true;

  sshConn = new Client();

  sshConn.on('ready', () => {
    console.log('[SSH] Connected to', config.host);
    sshConn.shell((err, stream) => {
      if (err) {
        console.error('[SSH] Shell error:', err.message);
        connecting = false;
        return;
      }
      sshStream = stream;
      sshReady = true;
      connecting = false;

      stream.on('close', () => {
        console.log('[SSH] Stream closed, reconnecting in 3s...');
        sshReady = false;
        sshStream = null;
        setTimeout(connectSSH, 3000);
      });

      stream.on('data', () => {
        // data ditangani per-command lewat listener sementara di sendCommand()
      });
    });
  });

  sshConn.on('error', (err) => {
    console.error('[SSH] Connection error:', err.message);
    sshReady = false;
    connecting = false;
    setTimeout(connectSSH, 3000);
  });

  // Banyak device embedded (termasuk ATEN) pakai auth keyboard-interactive,
  // bukan password biasa. Handler ini jawab prompt-nya otomatis.
  sshConn.on('keyboard-interactive', (name, instructions, lang, prompts, finish) => {
    finish(prompts.map(() => config.password));
  });

  sshConn.on('close', () => {
    console.log('[SSH] Connection closed, reconnecting in 3s...');
    sshReady = false;
    sshStream = null;
    connecting = false;
    setTimeout(connectSSH, 3000);
  });

  sshConn.connect({
    host: config.host,
    port: config.port,
    username: config.username,
    password: config.password,
    tryKeyboard: true,
    readyTimeout: 10000,
    // ATEN pakai algoritma SSH lama, paksa enable
    algorithms: {
      kex: [
        'diffie-hellman-group1-sha1',
        'diffie-hellman-group14-sha1',
        'diffie-hellman-group-exchange-sha1',
        'diffie-hellman-group-exchange-sha256'
      ],
      cipher: [
        'aes128-cbc', 'aes192-cbc', 'aes256-cbc',
        '3des-cbc', 'aes128-ctr', 'aes192-ctr', 'aes256-ctr'
      ],
      serverHostKey: ['ssh-rsa', 'ssh-dss'],
      hmac: ['hmac-sha1', 'hmac-sha2-256', 'hmac-md5']
    }
  });
}

connectSSH();

// ============================================
// Kirim command dan tunggu response
// ============================================
function sendCommand(cmd) {
  return new Promise((resolve, reject) => {
    if (!sshReady || !sshStream) {
      return reject(new Error('SSH belum terkoneksi ke ATEN. Cek device & jaringan.'));
    }
    commandQueue.push({ cmd, resolve, reject });
    processQueue();
  });
}

function processQueue() {
  if (processingQueue || commandQueue.length === 0) return;
  processingQueue = true;

  const { cmd, resolve, reject } = commandQueue.shift();

  let buffer = '';
  let timer = null;

  const onData = (data) => {
    buffer += data.toString('utf8');
    // reset timer setiap kali ada data baru masuk (debounce)
    if (timer) clearTimeout(timer);
    timer = setTimeout(finish, config.responseTimeout);
  };

  const finish = () => {
    sshStream.removeListener('data', onData);
    processingQueue = false;
    // Bersihkan output dari echo command itu sendiri
    let cleaned = buffer
      .split('\n')
      .filter((line) => !line.trim().startsWith(cmd.trim()))
      .join('\n')
      .trim();
    resolve(cleaned || buffer.trim());
    processQueue();
  };

  sshStream.on('data', onData);
  // safety timeout kalau device tidak respon sama sekali
  timer = setTimeout(finish, config.responseTimeout);

  sshStream.write(cmd + '\n');
}

// ============================================
// API ROUTES
// ============================================

// Status koneksi SSH
app.get('/api/status', (req, res) => {
  res.json({ connected: sshReady, host: config.host });
});

// Kirim command mentah (raw terminal)
app.post('/api/raw', async (req, res) => {
  try {
    const { command } = req.body;
    if (!command) return res.status(400).json({ error: 'command kosong' });
    const output = await sendCommand(command);
    res.json({ output });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Relay control: { port: 1-8, action: 'open'|'close'|'pulse'|'read', tpulse?: number }
app.post('/api/relay', async (req, res) => {
  try {
    const { port, action, tpulse } = req.body;
    const p = String(port).padStart(2, '0');
    let cmd = `relay p${p}`;
    if (action === 'pulse') {
      cmd += ` tpulse ${tpulse || 500} pulse`;
    } else {
      cmd += ` ${action}`;
    }
    const output = await sendCommand(cmd);
    res.json({ output });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// I/O control: { port: 1-8, action: 'read'|'open'|'close'|'pulse'|'type', type?: 'dry'|'vdc'|'dout', tpulse?: number }
app.post('/api/io', async (req, res) => {
  try {
    const { port, action, type, tpulse, lthresh, hthresh } = req.body;
    const p = String(port).padStart(2, '0');
    let cmd = `io p${p}`;

    if (action === 'type') {
      cmd += ` type ${type}`;
      if (type === 'vdc') {
        cmd += ` lthresh ${lthresh ?? 1} hthresh ${hthresh ?? 3}`;
      }
    } else if (action === 'pulse') {
      cmd += ` tpulse ${tpulse || 500} pulse`;
    } else {
      cmd += ` ${action}`; // open / close / read / toggle
    }

    const output = await sendCommand(cmd);
    res.json({ output });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Serial control: { port: 1-8, mode: 'ascii'|'hex', action: 'write'|'sendack'|'read'|'config', data?, baud?, type? }
app.post('/api/serial', async (req, res) => {
  try {
    const { port, mode, action, data, baud, type } = req.body;
    const p = String(port).padStart(2, '0');
    let cmd = `serial p${p}`;

    if (action === 'config') {
      cmd += ` type ${type || '485'} baud ${baud || 9600} dbit 8 parity none sbit 1 fctrl none`;
    } else if (action === 'read') {
      cmd += mode === 'hex' ? ' dtype hex read' : ' read';
    } else if (action === 'write') {
      // data dikirim apa adanya (terbukti firmware ini terima hex dengan/tanpa \x, dengan/tanpa spasi)
      cmd += mode === 'hex' ? ` dtype hex write "${data}"` : ` write "${data}"`;
    } else if (action === 'sendack') {
      cmd += mode === 'hex' ? ` dtype hex sendack "${data}"` : ` sendack "${data}"`;
    } else if (action === 'info') {
      // just "serial pXX" to show settings
    }

    const output = await sendCommand(cmd);
    res.json({ output, cmd });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Barrier preset command (langsung kirim hex mentah tanpa transform)
app.post('/api/barrier', async (req, res) => {
  try {
    const { port, action } = req.body; // action: 'up' | 'down'
    const p = String(port).padStart(2, '0');

    const presets = {
      up:   '55 AA 65 66 05 66 01 00 01 01 38 55 AA 65 66 05 66 01 00 01 01 38',
      down: '55 AA 65 66 05 65 01 00 01 01 37 55 AA 65 66 05 65 01 00 01 01 37'
    };

    const hex = presets[action];
    if (!hex) return res.status(400).json({ error: 'action harus "up" atau "down"' });

    const cmd = `serial p${p} dtype hex sendack "${hex}"`;
    const output = await sendCommand(cmd);
    res.json({ output, cmd });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Info device
app.get('/api/info', async (req, res) => {
  try {
    const output = await sendCommand('info');
    res.json({ output });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.listen(config.webPort, () => {
  console.log(`\n===========================================`);
  console.log(`  ATEN VK2200 Control Panel`);
  console.log(`  Buka browser: http://localhost:${config.webPort}`);
  console.log(`===========================================\n`);
});
