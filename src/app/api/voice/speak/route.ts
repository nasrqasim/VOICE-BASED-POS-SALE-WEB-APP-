import { NextRequest, NextResponse } from 'next/server';
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { z } from 'zod';
import { withAuth } from '@/lib/api/handler';

const speakSchema = z.object({
  text: z.string().min(1).max(600),
  rate: z.number().min(-5).max(5).optional(),
});

function listWindowsVoices(): Promise<Array<{ name: string; culture: string }>> {
  if (process.platform !== 'win32') return Promise.resolve([]);
  return new Promise((resolve) => {
    const script = `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.GetInstalledVoices() | ForEach-Object { @{ name = $_.VoiceInfo.Name; culture = $_.VoiceInfo.Culture.Name } } | ConvertTo-Json -Compress`;
    const ps = spawn('powershell', ['-NoProfile', '-Command', script], { windowsHide: true });
    let out = '';
    ps.stdout.on('data', (c) => (out += c.toString()));
    ps.on('close', () => {
      try {
        const parsed = JSON.parse(out.trim() || '[]');
        resolve(Array.isArray(parsed) ? parsed : [parsed]);
      } catch {
        resolve([]);
      }
    });
    ps.on('error', () => resolve([]));
  });
}

export async function GET() {
  return withAuth(undefined, async () => {
    const voices = await listWindowsVoices();
    const hasUrduVoice = voices.some((v) => v.culture.toLowerCase().startsWith('ur'));
    return NextResponse.json({
      platform: process.platform,
      supported: process.platform === 'win32' && voices.length > 0,
      hasUrduVoice,
      voices,
    });
  });
}

export async function POST(req: NextRequest) {
  return withAuth(undefined, async () => {
    if (process.platform !== 'win32') {
      return NextResponse.json({ error: 'Local SAPI TTS is only supported on Windows' }, { status: 400 });
    }
    const body = speakSchema.parse(await req.json());
    const tmpWav = path.join(os.tmpdir(), `erp-tts-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.wav`);
    const rate = Math.round(body.rate ?? 0);

    try {
      await new Promise<void>((resolve, reject) => {
        const safeText = body.text.replace(/"/g, ' ').replace(/\r?\n/g, ' ');
        const psScript = `
          Add-Type -AssemblyName System.Speech;
          $s = New-Object System.Speech.Synthesis.SpeechSynthesizer;
          $s.Rate = ${rate};
          $s.SetOutputToWaveFile('${tmpWav.replace(/'/g, "''")}');
          $s.Speak($env:ERP_TTS_TEXT);
          $s.Dispose();
        `;
        const ps = spawn('powershell', ['-NoProfile', '-Command', psScript], {
          windowsHide: true,
          env: { ...process.env, ERP_TTS_TEXT: safeText },
        });
        ps.on('close', (code) => {
          if (code === 0 && fs.existsSync(tmpWav)) resolve();
          else reject(new Error('Windows SAPI synthesis failed'));
        });
        ps.on('error', reject);
      });

      const buf = fs.readFileSync(tmpWav);
      return new NextResponse(new Uint8Array(buf), {
        status: 200,
        headers: { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' },
      });
    } finally {
      try {
        fs.unlinkSync(tmpWav);
      } catch {
        // ignore
      }
    }
  });
}
