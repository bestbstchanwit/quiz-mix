import { createServer } from 'node:http';
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import QRCode from 'qrcode';
import { categories, drawQuestions, questionKey } from './questions.js';

const questionCount = 20;
const questionBankSize = categories.reduce((total, category) => total + category.count, 0);
const defaultSeconds = 20;
const revealDuration = 5000;
const allowedSeconds = [10, 15, 20, 30, 45];
const volumePath = process.env.RAILWAY_VOLUME_MOUNT_PATH;
const databasePath = process.env.QUIZ_DATABASE || (volumePath ? join(volumePath, 'rooms.sqlite') : 'rooms.sqlite');
const database = new DatabaseSync(databasePath);
database.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, updated INTEGER NOT NULL, data TEXT NOT NULL);
`);
const findRoom = database.prepare('SELECT data FROM rooms WHERE code = ?');
const writeRoom = database.prepare('INSERT OR REPLACE INTO rooms VALUES (?, ?, ?)');
const purgeRooms = database.prepare('DELETE FROM rooms WHERE updated < ?');
const save = room => writeRoom.run(room.code, Date.now(), JSON.stringify(room));
const token = () => randomBytes(24).toString('base64url');
const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const roomLifetime = 24 * 60 * 60 * 1000;
const port = Number(process.env.PORT || 3000);
const publicOrigin = process.env.PUBLIC_ORIGIN ? new URL(process.env.PUBLIC_ORIGIN).origin : undefined;
purgeRooms.run(Date.now() - roomLifetime);
setInterval(() => purgeRooms.run(Date.now() - roomLifetime), 60 * 60 * 1000).unref();

function error(status, message) {
  throw Object.assign(new Error(message), { status });
}

function readRoom(code) {
  const row = findRoom.get(code);
  if (!row) error(404, 'ไม่พบห้องนี้ ตรวจสอบรหัสแล้วลองอีกครั้ง');
  const room = JSON.parse(row.data);
  room.questionHistory ??= room.questions.slice(0, room.index + 1)
    .map(question => questionKey(question.category, question.prompt));
  return room;
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 8192) error(413, 'ข้อมูลมีขนาดใหญ่เกินไป');
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString());
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {}
  error(400, 'ข้อมูลไม่ถูกต้อง');
}

function json(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function isHost(room, value) {
  const given = Buffer.from(value || '');
  const expected = Buffer.from(room.hostToken);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

function beginQuestion(room, now) {
  room.phase = 'question';
  room.startedAt = now;
  room.deadline = now + room.seconds * 1000;
  const question = room.questions[room.index];
  const key = questionKey(question.category, question.prompt);
  room.questionHistory = [...room.questionHistory.filter(previous => previous !== key), key].slice(-questionBankSize);
}

function finishRound(room) {
  room.phase = 'finished';
  delete room.pausedAt;
  delete room.revealDeadline;
}

function advanceQuestion(room, now) {
  if (room.index === questionCount - 1) {
    finishRound(room);
  } else {
    delete room.revealDeadline;
    room.index++;
    beginQuestion(room, now);
  }
}

function updatePhase(room, now) {
  if (room.pausedAt) return false;
  if (room.phase === 'reveal') {
    if (!room.revealDeadline) {
      room.revealDeadline = now + revealDuration;
      return true;
    }
    if (now >= room.revealDeadline) {
      advanceQuestion(room, now);
      return true;
    }
  }
  if (room.phase === 'question' && (now >= room.deadline || room.players.every(player => player.answers[room.index]))) {
    room.phase = 'reveal';
    room.revealDeadline = now + revealDuration;
    return true;
  }
  return false;
}

function ranking(room) {
  let lastScore;
  let place;
  return room.players.map(player => ({
    id: player.id,
    name: player.name,
    score: player.answers.reduce((total, answer) => total + (answer?.points || 0), 0),
    correct: player.answers.filter(answer => answer?.points > 0).length,
  })).sort((a, b) => b.score - a.score)
    .map((player, index) => {
      if (player.score !== lastScore) place = index + 1;
      lastScore = player.score;
      return { ...player, place };
    });
}

function summarize(room, host, player, now) {
  const question = room.questions[room.index];
  const { phase, seconds, index, deadline, categoryIds } = room;
  const reveal = phase === 'reveal';
  const standings = phase === 'finished' ? ranking(room) : null;
  const personal = player?.answers[index];
  return {
    code: room.code, phase, seconds, index, deadline, categoryIds, serverTime: now, questionCount,
    pausedAt: room.pausedAt,
    revealDeadline: reveal ? room.revealDeadline : undefined,
    players: phase === 'lobby' ? room.players.map(({ id, name }) => ({ id, name })) : undefined,
    playerCount: room.players.length,
    answerCount: phase === 'question' || reveal ? room.players.filter(item => item.answers[index]).length : undefined,
    category: question?.category,
    question: host && question && (phase === 'question' || reveal) ? {
      prompt: question.prompt, options: question.options, correct: reveal ? question.correct : undefined,
    } : undefined,
    me: player ? { id: player.id, name: player.name, choice: personal?.choice, points: reveal ? personal?.points : undefined } : undefined,
    standings,
  };
}

async function api(req, res, url) {
  if (req.method === 'GET' && url.pathname === '/api/config') {
    return json(res, { categories, questionCount, defaultSeconds, allowedSeconds, publicOrigin });
  }
  if (req.method === 'POST' && url.pathname === '/api/rooms') {
    const body = await readBody(req);
    const categoryIds = Array.isArray(body.categories)
      ? categories.filter(category => body.categories.includes(category.id)).map(category => category.id)
      : categories.map(category => category.id);
    const available = categories.filter(category => categoryIds.includes(category.id)).reduce((total, category) => total + category.count, 0);
    if (available < questionCount) error(400, 'เลือกหมวดที่มีคำถามรวมกันอย่างน้อย 20 ข้อ');
    const seconds = body.seconds ?? defaultSeconds;
    if (!allowedSeconds.includes(seconds)) error(400, 'กรุณาเลือกเวลาต่อข้อจากตัวเลือกที่กำหนด');
    let code;
    do {
      code = Array.from({ length: 6 }, () => letters[randomInt(letters.length)]).join('');
    } while (findRoom.get(code));
    const room = { code, hostToken: token(), categoryIds, seconds, phase: 'lobby', index: -1, players: [], questions: [], questionHistory: [] };
    save(room);
    return json(res, { code, hostToken: room.hostToken }, 201);
  }

  const match = /^\/api\/rooms\/([A-Z0-9]{6})(?:\/(join|action|answer|qr))?$/.exec(url.pathname);
  if (!match) error(404, 'ไม่พบหน้าที่ต้องการ');
  const [, code, endpoint] = match;
  const credential = req.headers.authorization?.replace(/^Bearer /, '');
  const body = req.method === 'POST' ? await readBody(req) : null;
  const room = readRoom(code);
  const now = Date.now();
  if (updatePhase(room, now)) save(room);
  const host = isHost(room, credential);
  const player = room.players.find(item => item.token === credential);

  if (req.method === 'GET' && !endpoint) {
    if (!host && !player) error(401, 'กรุณาเข้าห้องก่อน');
    return json(res, summarize(room, host, player, now));
  }

  if (req.method === 'GET' && endpoint === 'qr') {
    if (!host) error(403, 'เฉพาะโฮสต์ที่เข้าถึง QR ได้');
    let origin;
    try {
      origin = new URL(publicOrigin || url.searchParams.get('origin') || '');
      if (!['http:', 'https:'].includes(origin.protocol) || origin.origin.length > 240) throw new Error();
    } catch {
      error(400, 'ลิงก์เข้าห้องไม่ถูกต้อง');
    }
    const link = new URL('/join/' + code, origin).href;
    const png = await QRCode.toBuffer(link, { width: 360, margin: 3, color: { dark: '#1b1533', light: '#ffffff' } });
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
    return res.end(png);
  }

  if (req.method === 'POST' && endpoint === 'join') {
    if (room.phase !== 'lobby') error(409, 'ห้องนี้เริ่มเกมแล้ว');
    const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
    if (!name || name.length > 24) error(400, 'ใส่ชื่อเล่น 1–24 ตัวอักษร');
    if (room.players.some(item => item.name.toLowerCase() === name.toLowerCase())) error(409, 'ชื่อนี้มีคนใช้แล้ว ลองเปลี่ยนชื่อเล่น');
    if (room.players.length >= 60) error(409, 'ห้องนี้เต็มแล้ว');
    const member = { id: randomBytes(8).toString('hex'), token: token(), name, answers: [] };
    room.players.push(member);
    save(room);
    return json(res, { token: member.token }, 201);
  }

  if (req.method === 'POST' && endpoint === 'action') {
    if (!host) error(403, 'เฉพาะโฮสต์ที่ควบคุมเกมได้');
    const playing = room.phase === 'question' || room.phase === 'reveal';
    if (body.action === 'start' && room.phase === 'lobby') {
      if (room.players.length === 0) error(409, 'รอให้มีผู้เล่นเข้าห้องอย่างน้อย 1 คน');
      room.questions = drawQuestions(room.categoryIds, questionCount, room.questionHistory);
      room.index = 0;
      beginQuestion(room, now);
    } else if (body.action === 'pause' && playing) {
      room.pausedAt ??= now;
    } else if (body.action === 'resume' && playing) {
      if (room.pausedAt) {
        const activeDeadline = room.phase === 'question' ? 'deadline' : 'revealDeadline';
        room[activeDeadline] += now - room.pausedAt;
        delete room.pausedAt;
      }
    } else if (body.action === 'end' && (playing || room.phase === 'finished')) {
      finishRound(room);
    } else if (body.action === 'next' && room.phase === 'reveal' && body.index === room.index) {
      if (room.pausedAt) error(409, 'กดเล่นต่อก่อนข้ามไปข้อถัดไป');
      advanceQuestion(room, now);
    } else if (body.action === 'next' && (body.index === room.index - 1 || (room.phase === 'finished' && body.index === room.index))) {
      return json(res, summarize(room, host, player, now));
    } else if (body.action === 'replay' && room.phase === 'finished') {
      room.phase = 'lobby';
      room.index = -1;
      room.deadline = null;
      room.questions = [];
      for (const member of room.players) member.answers = [];
    } else {
      error(409, 'ยังทำรายการนี้ไม่ได้');
    }
    save(room);
    return json(res, summarize(room, host, player, now));
  }

  if (req.method === 'POST' && endpoint === 'answer') {
    if (!player) error(401, 'กรุณาเข้าห้องก่อนตอบ');
    const { choice, index } = body;
    if (!Number.isInteger(choice) || choice < 0 || choice > 3) error(400, 'กรุณาเลือก A, B, C หรือ D');
    if (room.index !== index) error(409, 'คำถามเปลี่ยนแล้ว');
    if (player.answers[index]) return json(res, summarize(room, host, player, now));
    if (room.pausedAt) error(409, 'โฮสต์หยุดเกมชั่วคราว รอกดเล่นต่อ');
    if (room.phase !== 'question') error(409, 'หมดเวลาตอบข้อนี้แล้ว');
    const correct = room.questions[index].correct === choice;
    const bonus = Math.round(500 * (room.deadline - now) / (room.seconds * 1000));
    player.answers[index] = { choice, points: correct ? 500 + bonus : 0 };
    updatePhase(room, now);
    save(room);
    return json(res, summarize(room, host, player, now));
  }

  error(405, 'วิธีเรียกใช้งานไม่ถูกต้อง');
}

const mime = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  woff2: 'font/woff2', svg: 'image/svg+xml', png: 'image/png',
};

function assetPath(path) {
  if (path === '/' || /^\/(join|host)(\/[A-Z0-9]{6})?\/?$/i.test(path)) return 'public/index.html';
  if (/^\/(app\.js|style\.css)$/.test(path)) return 'public' + path;
  if (/^\/icons\/[a-z0-9-]+\.svg$/.test(path)) return 'node_modules/lucide-static' + path;
  const font = /^\/fonts\/(noto-sans-thai|outfit)\/([a-z0-9-]+\.woff2)$/.exec(path);
  if (font) return 'node_modules/@fontsource-variable/' + font[1] + '/files/' + font[2];
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    const file = assetPath(url.pathname);
    if (!file) error(404, 'ไม่พบหน้าที่ต้องการ');
    const contents = await readFile(new URL(file, import.meta.url));
    res.writeHead(200, { 'Content-Type': mime[file.split('.').pop()], 'Cache-Control': 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : contents);
  } catch (failure) {
    const status = failure.status || (failure.code === 'ENOENT' ? 404 : 500);
    if (status === 500) console.error(failure);
    if (!res.headersSent) json(res, { error: status === 500 ? 'เกิดข้อผิดพลาด ลองใหม่อีกครั้ง' : failure.status ? failure.message : 'ไม่พบไฟล์' }, status);
    else res.end();
  }
}).listen(port, '0.0.0.0', () => console.log('QuizMix listening on port ' + port));
