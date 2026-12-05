import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/api/handler';
import { getLocalWhisperStatus, transcribeAudioBuffer } from '@/lib/voice/whisper-engine';

export async function GET() {
  return withAuth(undefined, async () => {
    const status = await getLocalWhisperStatus();
    return NextResponse.json(status);
  });
}

export async function POST(req: NextRequest) {
  return withAuth(undefined, async () => {
    const formData = await req.formData();
    const audio = formData.get('audio');
    const langRaw = String(formData.get('language') || 'auto');
    const fieldHintRaw = formData.get('fieldHint');
    const fieldHint = typeof fieldHintRaw === 'string' && fieldHintRaw.trim() ? fieldHintRaw.trim() : null;
    const language: 'en' | 'ur' | 'auto' =
      langRaw.startsWith('ur') ? 'ur' : langRaw === 'en' ? 'en' : 'auto';

    if (!audio || !(audio instanceof Blob)) {
      return NextResponse.json({ error: 'Missing WAV audio blob' }, { status: 400 });
    }

    const arrayBuf = await audio.arrayBuffer();
    const wavBuffer = Buffer.from(arrayBuf);
    if (wavBuffer.length < 44) {
      return NextResponse.json({ error: 'Audio buffer too small' }, { status: 400 });
    }

    const result = await transcribeAudioBuffer(wavBuffer, language, fieldHint);
    return NextResponse.json(result);
  });
}
