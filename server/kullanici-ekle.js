'use strict';
// Kullanım:
//   node server/kullanici-ekle.js <kullanıcı-adı veya e-posta>   → parolayı sorar, AUTH_USERS için satır yazar
//   node server/kullanici-ekle.js --gizli-anahtar    → SESSION_SECRET için rastgele değer üretir
// Parola ekrana yazılmaz; çıktıdaki özet parolanın kendisini içermez.

const { randomBytes } = require('node:crypto');
const readline = require('node:readline');
const { hashPassword, USER_RE } = require('./server.js');

function askHidden(question) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = text => { if (text.includes(question)) process.stdout.write(text); };
    rl.question(question, answer => { rl.close(); process.stdout.write('\n'); resolve(answer); });
  });
}

async function readStdin() {
  let data = '';
  for await (const chunk of process.stdin) data += chunk;
  return data.replace(/\r?\n$/, '');
}

async function main() {
  const arg = process.argv[2];
  if (arg === '--gizli-anahtar') {
    console.log(randomBytes(32).toString('base64url'));
    return;
  }
  const user = String(arg || '').trim().toLowerCase();
  if (!USER_RE.test(user)) {
    console.error('Kullanım: node server/kullanici-ekle.js <kullanıcı-adı veya e-posta>  (ör. sahizer@sahizer.com)');
    process.exit(2);
  }
  let password;
  if (process.stdin.isTTY) {
    password = await askHidden('Parola: ');
    if (password !== await askHidden('Parola (tekrar): ')) { console.error('Parolalar eşleşmiyor.'); process.exit(1); }
  } else {
    password = await readStdin();
  }
  if (password.length < 10) { console.error('Parola en az 10 karakter olmalı.'); process.exit(1); }
  console.log(`${user}:${hashPassword(password)}`);
}

main();
