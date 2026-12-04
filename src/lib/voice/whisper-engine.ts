import { spawn, type ChildProcess } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { getDb } from '@/lib/db/connection';

const WHISPER_PORT = Number(process.env.WHISPER_SERVER_PORT || 8178);
const WHISPER_HOST = '127.0.0.1';

const globalForWhisper = globalThis as unknown as {
  __whisperProc?: ChildProcess | null;
  __whisperReady?: Promise<boolean> | null;
  __whisperModelPath?: string;
};

export interface LocalWhisperStatus {
  available: boolean;
  serverRunning: boolean;
  binaryPath: string | null;
  cliPath: string | null;
  modelPath: string | null;
  modelName: string | null;
  modelSizeMB: number | null;
  cpuModel: string;
  cpuCores: number;
  totalRamGB: number;
  freeRamGB: number;
}

const PREFERRED_MODELS = [
  'ggml-base.bin',
  'ggml-base-q5_1.bin',
  'ggml-small-q5_1.bin',
  'ggml-tiny.bin',
  'ggml-tiny-q5_1.bin',
];

export function resolveWhisperPaths() {
  const root = process.env.VOICE_ENGINE_DIR || path.join(process.cwd(), 'voice-engine');
  const serverBin = path.join(root, 'whisper', 'Release', 'whisper-server.exe');
  const cliBin = path.join(root, 'whisper', 'Release', 'whisper-cli.exe');
  const modelsDir = path.join(root, 'models');

  let modelPath: string | null = null;
  let modelName: string | null = null;
  let modelSizeMB: number | null = null;

  if (fs.existsSync(modelsDir)) {
    for (const m of PREFERRED_MODELS) {
      const candidate = path.join(modelsDir, m);
      if (fs.existsSync(candidate) && fs.statSync(candidate).size > 1_000_000) {
        modelPath = candidate;
        modelName = m;
        modelSizeMB = Number((fs.statSync(candidate).size / (1024 * 1024)).toFixed(1));
        break;
      }
    }
    if (!modelPath) {
      const anyBin = fs
        .readdirSync(modelsDir)
        .find((f) => f.endsWith('.bin') && fs.statSync(path.join(modelsDir, f)).size > 1_000_000);
      if (anyBin) {
        modelPath = path.join(modelsDir, anyBin);
        modelName = anyBin;
        modelSizeMB = Number((fs.statSync(modelPath).size / (1024 * 1024)).toFixed(1));
      }
    }
  }

  return {
    serverExists: fs.existsSync(serverBin),
    cliExists: fs.existsSync(cliBin),
    serverBin: fs.existsSync(serverBin) ? serverBin : null,
    cliBin: fs.existsSync(cliBin) ? cliBin : null,
    modelPath,
    modelName,
    modelSizeMB,
  };
}

export async function isWhisperServerHealthy(): Promise<boolean> {
  try {
    const res = await fetch(`http://${WHISPER_HOST}:${WHISPER_PORT}/`, {
      signal: AbortSignal.timeout(1200),
    });
    return res.ok || res.status === 404;
  } catch {
    return false;
  }
}

export async function getLocalWhisperStatus(): Promise<LocalWhisperStatus> {
  const paths = resolveWhisperPaths();
  const running = await isWhisperServerHealthy();
  const cpus = os.cpus();

  return {
    available: Boolean((paths.serverExists || paths.cliExists) && paths.modelPath),
    serverRunning: running,
    binaryPath: paths.serverBin,
    cliPath: paths.cliBin,
    modelPath: paths.modelPath,
    modelName: paths.modelName,
    modelSizeMB: paths.modelSizeMB,
    cpuModel: cpus[0]?.model?.trim() || 'Unknown CPU',
    cpuCores: cpus.length,
    totalRamGB: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
    freeRamGB: Number((os.freemem() / 1024 ** 3).toFixed(1)),
  };
}

export function buildBusinessPrompt(): string {
  const baseTerms =
    'System, customer page par jao, Add New Customer par click karo, jiska naam, Nasr, Ali Raza, Ahmed, neeche scroll karo, upar scroll karo, opening balance debit credit, confirm and save kar do, ab doosra customer, isko cancel karo, vendor page par jao, sales page kholo, diesel expense, cash, bank, ledger, invoice, print';
  try {
    const db = getDb();
    const custNames = (
      db.prepare(`SELECT name FROM customers WHERE status = 'active' ORDER BY id DESC LIMIT 25`).all() as Array<{ name: string }>
    ).map((r) => r.name);
    const vendNames = (
      db.prepare(`SELECT name FROM vendors WHERE status = 'active' ORDER BY id DESC LIMIT 20`).all() as Array<{ name: string }>
    ).map((r) => r.name);
    const itemNames = (
      db.prepare(`SELECT name FROM items WHERE status = 'active' ORDER BY id DESC LIMIT 30`).all() as Array<{ name: string }>
    ).map((r) => r.name);
    return [baseTerms, ...custNames, ...vendNames, ...itemNames].join(', ').slice(0, 900);
  } catch {
    return baseTerms;
  }
}

async function ensureWhisperServerStarted(): Promise<boolean> {
  if (await isWhisperServerHealthy()) return true;

  if (globalForWhisper.__whisperReady) {
    return globalForWhisper.__whisperReady;
  }

  const paths = resolveWhisperPaths();
  if (!paths.serverBin || !paths.modelPath) return false;

  const threads = Math.min(6, Math.max(2, Math.floor(os.cpus().length / 2)));

  globalForWhisper.__whisperReady = new Promise<boolean>((resolve) => {
    try {
      if (globalForWhisper.__whisperProc && !globalForWhisper.__whisperProc.killed) {
        try {
          globalForWhisper.__whisperProc.kill();
        } catch {
          // ignore
        }
      }

      const proc = spawn(
        paths.serverBin!,
        [
          '-m',
          paths.modelPath!,
          '--host',
          WHISPER_HOST,
          '--port',
          String(WHISPER_PORT),
          '-t',
          String(threads),
          '-l',
          'en',
          '-sns',
          '--no-timestamps',
          '--carry-initial-prompt',
          '--prompt',
          buildBusinessPrompt(),
        ],
        {
          cwd: path.dirname(paths.serverBin!),
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
        }
      );

      globalForWhisper.__whisperProc = proc;
      globalForWhisper.__whisperModelPath = paths.modelPath!;

      proc.on('exit', () => {
        globalForWhisper.__whisperProc = null;
        globalForWhisper.__whisperReady = null;
      });

      let attempts = 0;
      const timer = setInterval(async () => {
        attempts += 1;
        if (await isWhisperServerHealthy()) {
          clearInterval(timer);
          globalForWhisper.__whisperReady = null;
          resolve(true);
        } else if (attempts >= 40) {
          clearInterval(timer);
          globalForWhisper.__whisperReady = null;
          resolve(false);
        }
      }, 250);
    } catch {
      globalForWhisper.__whisperReady = null;
      resolve(false);
    }
  });

  return globalForWhisper.__whisperReady;
}

export function cleanWhisperTranscript(raw: string): string {
  return raw
    .replace(/\[BLANK_AUDIO\]/gi, '')
    .replace(/\[.*?\]/g, '')
    .replace(/\(.*?\)/g, '')
    .replace(/♪+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface LocalTranscribeResult {
  text: string;
  language: string;
  durationMs: number;
  engine: 'whisper-server' | 'whisper-cli';
}

export async function transcribeAudioBuffer(
  wavBuffer: Buffer,
  language: 'en' | 'ur' | 'auto' = 'en'
): Promise<LocalTranscribeResult> {
  const started = Date.now();
  const paths = resolveWhisperPaths();
  if (!paths.modelPath) {
    throw new Error('Local Whisper model is not installed in voice-engine/models/. Run setup or use manual text input.');
  }

  const prompt = buildBusinessPrompt();
  const langArg = language === 'ur' ? 'ur' : language === 'auto' ? 'auto' : 'en';

  // Primary: fast persistent whisper-server.exe
  const serverOk = await ensureWhisperServerStarted();
  if (serverOk) {
    const formData = new FormData();
    const blob = new Blob([new Uint8Array(wavBuffer)], { type: 'audio/wav' });
    formData.append('file', blob, 'speech.wav');
    formData.append('temperature', '0.0');
    formData.append('response_format', 'json');
    formData.append('language', langArg);
    formData.append('prompt', prompt);

    const res = await fetch(`http://${WHISPER_HOST}:${WHISPER_PORT}/inference`, {
      method: 'POST',
      body: formData,
      signal: AbortSignal.timeout(30000),
    });

    if (res.ok) {
      const json = (await res.json()) as { text?: string };
      return {
        text: cleanWhisperTranscript(json.text || ''),
        language: langArg,
        durationMs: Date.now() - started,
        engine: 'whisper-server',
      };
    }
  }

  // Fallback: direct whisper-cli.exe invocation
  if (!paths.cliBin) {
    throw new Error('Neither whisper-server.exe nor whisper-cli.exe could run locally.');
  }

  const tmpWav = path.join(os.tmpdir(), `erp-voice-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.wav`);
  fs.writeFileSync(tmpWav, wavBuffer);

  try {
    const rawText = await new Promise<string>((resolve, reject) => {
      const proc = spawn(
        paths.cliBin!,
        [
          '-m',
          paths.modelPath!,
          '-f',
          tmpWav,
          '-l',
          langArg,
          '-nt',
          '-sns',
          '--prompt',
          prompt,
        ],
        {
          cwd: path.dirname(paths.cliBin!),
          windowsHide: true,
        }
      );

      let stdout = '';
      let stderr = '';
      proc.stdout.on('data', (c) => (stdout += c.toString()));
      proc.stderr.on('data', (c) => (stderr += c.toString()));
      proc.on('close', (code) => {
        if (code === 0) resolve(stdout);
        else reject(new Error(stderr || `whisper-cli exited with code ${code}`));
      });
      proc.on('error', reject);
    });

    return {
      text: cleanWhisperTranscript(rawText),
      language: langArg,
      durationMs: Date.now() - started,
      engine: 'whisper-cli',
    };
  } finally {
    try {
      fs.unlinkSync(tmpWav);
    } catch {
      // ignore
    }
  }
}
