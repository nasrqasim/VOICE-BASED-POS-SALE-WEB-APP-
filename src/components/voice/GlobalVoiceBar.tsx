'use client';

import { useState } from 'react';
import {
  Mic,
  MicOff,
  Pause,
  Play,
  Volume2,
  VolumeX,
  RotateCcw,
  Repeat,
  Send,
  ChevronUp,
  ChevronDown,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Cpu,
} from 'lucide-react';
import { useVoiceAssistant } from './VoiceAssistantProvider';
import { Badge, Button } from '@/components/ui';
import type { GlobalVoiceState } from '@/lib/voice/global-interpreter';

const STATE_META: Record<GlobalVoiceState, { label: string; color: 'gray' | 'blue' | 'green' | 'yellow' | 'red' }> = {
  initializing: { label: 'Initializing', color: 'yellow' },
  waiting_for_wake_word: { label: 'Ready — waiting for "SYSTEM"', color: 'green' },
  wake_word_detected: { label: 'Wake word detected', color: 'blue' },
  listening_for_command: { label: 'Listening for command', color: 'red' },
  processing_command: { label: 'Processing command', color: 'blue' },
  navigating: { label: 'Navigating to page', color: 'blue' },
  filling_form: { label: 'Filling form', color: 'yellow' },
  waiting_for_confirmation: { label: 'Waiting for confirmation', color: 'yellow' },
  saving_transaction: { label: 'Saving transaction', color: 'blue' },
  printing: { label: 'Printing', color: 'blue' },
  completed: { label: 'Completed', color: 'green' },
  error: { label: 'Error', color: 'red' },
  paused: { label: 'Paused', color: 'gray' },
  disabled: { label: 'Voice Off', color: 'gray' },
};

export function GlobalVoiceBar() {
  const va = useVoiceAssistant();
  const [expanded, setExpanded] = useState(false);
  const [manualText, setManualText] = useState('');

  const meta = STATE_META[va.state];

  async function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cmd = manualText.trim();
    if (!cmd) return;
    setManualText('');
    await va.submitCommand(cmd, true);
  }

  return (
    <div className="no-print border-t bg-white shadow-2xl z-40" style={{ borderColor: 'var(--border)' }}>
      {/* Confirmation / Clarification Banner */}
      {(va.pendingPreview || va.clarifyOptions.length > 0) && (
        <div className="px-4 py-3 bg-indigo-50 border-b border-indigo-200 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            {va.pendingPreview && (
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="font-bold text-indigo-950">{va.pendingPreview.title}:</span>
                {va.pendingPreview.lines.map((l, idx) => (
                  <span key={idx} className="px-2 py-0.5 rounded bg-white border border-indigo-200 text-slate-800">
                    <span className="text-slate-500">{l.label}:</span> <strong>{l.value}</strong>
                  </span>
                ))}
              </div>
            )}
            {va.clarifyOptions.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-semibold text-amber-900">Select match:</span>
                {va.clarifyOptions.map((opt, idx) => (
                  <button
                    key={idx}
                    onClick={opt.onPick}
                    className="px-2.5 py-1 rounded bg-white border border-amber-400 text-amber-950 font-medium hover:bg-amber-600 hover:text-white"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {va.state === 'waiting_for_confirmation' && (
            <div className="flex items-center gap-2">
              <Button size="sm" variant="secondary" icon={<XCircle size={14} />} onClick={va.cancelPending}>
                Cancel
              </Button>
              <Button
                size="sm"
                className="!bg-emerald-600 hover:!bg-emerald-700"
                icon={<CheckCircle2 size={14} />}
                onClick={va.confirmPending}
              >
                Confirm &amp; Save
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Compact Persistent Assistant Bar */}
      <div className="px-4 py-2 flex flex-wrap items-center gap-3">
        {/* Mic Status & True Audio Meter */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => (va.enabled ? (va.micRunning ? va.pauseListening() : va.resumeListening()) : va.enableVoice())}
            className={`w-9 h-9 rounded-full flex items-center justify-center text-white transition-all ${
              va.micRunning
                ? va.isSpeakingAudio
                  ? 'bg-red-600 ring-4 ring-red-200 scale-105'
                  : 'bg-emerald-600'
                : 'bg-slate-500 hover:bg-indigo-600'
            }`}
            title={va.micRunning ? 'Pause Voice Listening' : 'Start / Resume Voice Listening'}
          >
            {va.micRunning ? <Mic size={16} /> : <MicOff size={16} />}
          </button>

          {/* True RMS Audio Level Bar */}
          <div className="w-12 h-2 rounded-full bg-slate-200 overflow-hidden" title="Live Microphone Audio Level">
            <div
              className={`h-full transition-all duration-75 ${va.isSpeakingAudio ? 'bg-red-500' : 'bg-emerald-500'}`}
              style={{ width: `${Math.round((va.micRunning ? va.micLevel : 0) * 100)}%` }}
            />
          </div>

          <Badge label={meta.label} color={meta.color} />
        </div>

        {/* Recognized Command / Assistant Reply */}
        <div className="flex-1 min-w-52 text-xs truncate">
          {va.errorMessage ? (
            <span className="text-red-600 font-medium inline-flex items-center gap-1">
              <AlertCircle size={13} /> {va.errorMessage}
            </span>
          ) : va.assistantReply ? (
            <span className="text-slate-800">
              <strong style={{ color: 'var(--navy)' }}>Assistant:</strong> {va.assistantReply}
              {va.transcript ? <span className="text-slate-400 ml-2">({va.transcript})</span> : null}
            </span>
          ) : (
            <span className="text-slate-500">{va.currentAction}</span>
          )}
        </div>

        {/* Manual Offline Command Input */}
        <form onSubmit={handleManualSubmit} className="flex items-center gap-1.5">
          <input
            type="text"
            value={manualText}
            onChange={(e) => setManualText(e.target.value)}
            placeholder='Type command (e.g. "System, open customers")'
            className="w-60 px-2.5 py-1.5 rounded-lg border text-xs bg-slate-50 focus:bg-white"
            style={{ borderColor: 'var(--border)', outline: 'none' }}
          />
          <button
            type="submit"
            className="p-1.5 rounded-lg bg-indigo-600 text-white hover:bg-indigo-700"
            title="Run Voice Command"
          >
            <Send size={13} />
          </button>
        </form>

        {/* Controls */}
        <div className="flex items-center gap-1">
          {va.enabled ? (
            va.micRunning ? (
              <button onClick={va.pauseListening} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600" title="Pause Listening">
                <Pause size={14} />
              </button>
            ) : (
              <button onClick={va.resumeListening} className="p-1.5 rounded-lg hover:bg-slate-100 text-emerald-700" title="Resume Listening">
                <Play size={14} />
              </button>
            )
          ) : (
            <button onClick={va.enableVoice} className="px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-medium">
              Enable Voice
            </button>
          )}

          {va.enabled && (
            <button onClick={va.disableVoice} className="px-2 py-1 rounded-lg hover:bg-red-50 text-red-600 text-xs" title="Disable Voice">
              Off
            </button>
          )}

          <button onClick={va.repeatLastResponse} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600" title="Repeat Last Response">
            <Repeat size={14} />
          </button>
          <button onClick={va.clearTranscript} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600" title="Clear Transcript">
            <RotateCcw size={14} />
          </button>
          <button
            onClick={() => va.setTtsEnabled(!va.ttsEnabled)}
            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600"
            title={va.ttsEnabled ? 'Mute Voice Responses' : 'Enable Voice Responses'}
          >
            {va.ttsEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
          </button>
          <button
            onClick={() => setExpanded((v) => !v)}
            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600"
            title="Expand Voice Console"
          >
            {expanded ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
          </button>
        </div>
      </div>

      {/* Expanded Global Voice Console */}
      {expanded && (
        <div className="px-4 py-3 border-t bg-slate-50 grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs" style={{ borderColor: 'var(--border)' }}>
          <div className="space-y-1.5">
            <div className="font-bold text-slate-700 flex items-center gap-1.5">
              <Cpu size={14} /> Offline Voice Pipeline Status
            </div>
            <div>
              <strong>Local STT Engine:</strong>{' '}
              {va.engineStatus?.available
                ? `whisper.cpp (${va.engineStatus.modelName}, ${va.engineStatus.modelSizeMB} MB)`
                : 'Model not installed yet — text fallback active'}
            </div>
            <div>
              <strong>Current Page:</strong> <code>{va.currentPage}</code>
            </div>
            <div>
              <strong>Current Action:</strong> {va.currentAction}
            </div>
            <div>
              <strong>Interpreted Command:</strong> {va.interpretedCommand || '—'}
            </div>
            {va.missingInfo && (
              <div className="text-amber-700">
                <strong>Missing Info:</strong> {va.missingInfo}
              </div>
            )}
            <div className="flex items-center gap-2 pt-1">
              <span>Language:</span>
              <select
                value={va.language}
                onChange={(e) => va.setLanguage(e.target.value as 'en' | 'ur' | 'auto')}
                className="px-2 py-1 rounded border bg-white text-xs"
              >
                <option value="en">English / Roman Urdu (Offline Whisper)</option>
                <option value="ur">Urdu (Offline Whisper)</option>
                <option value="auto">Auto-Detect (Offline Whisper)</option>
              </select>
            </div>
          </div>

          <div className="lg:col-span-2 space-y-1.5">
            <div className="font-bold text-slate-700">Conversation &amp; Action Log</div>
            <div className="bg-white border rounded-lg p-2.5 h-32 overflow-y-auto space-y-1" style={{ borderColor: 'var(--border)' }}>
              {va.history.length === 0 ? (
                <div className="text-slate-400">
                  Say &ldquo;SYSTEM&rdquo; followed by any command — e.g. &ldquo;System, create a new customer&rdquo;, &ldquo;System, make a sale&rdquo;, or &ldquo;System, add diesel expense of 3000 in cash&rdquo;.
                </div>
              ) : (
                va.history.map((h) => (
                  <div key={h.id} className="flex justify-between gap-2">
                    <span>
                      <strong className={h.role === 'user' ? 'text-indigo-700' : 'text-emerald-700'}>
                        {h.role === 'user' ? 'You:' : 'System:'}
                      </strong>{' '}
                      {h.text}
                    </span>
                    <span className="text-[10px] text-slate-400 flex-shrink-0">{h.time}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
