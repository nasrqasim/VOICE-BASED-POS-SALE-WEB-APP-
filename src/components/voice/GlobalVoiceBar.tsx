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
  Bug,
  ListChecks,
} from 'lucide-react';
import { useVoiceAssistant } from './VoiceAssistantProvider';
import { Badge, Button } from '@/components/ui';
import type { GlobalVoiceState } from '@/lib/voice/global-interpreter';

const STATE_META: Record<GlobalVoiceState, { label: string; color: 'gray' | 'blue' | 'green' | 'yellow' | 'red' }> = {
  initializing: { label: 'Initializing', color: 'yellow' },
  waiting_for_wake_word: { label: 'Standby — say "SYSTEM"', color: 'green' },
  wake_word_detected: { label: 'Wake Word Detected', color: 'blue' },
  active_conversation: { label: 'Active Conversation', color: 'green' },
  listening_for_command: { label: 'Listening for Command', color: 'red' },
  capturing_command: { label: 'Capturing Command…', color: 'red' },
  processing_command: { label: 'Processing Command', color: 'blue' },
  assistant_speaking: { label: 'Assistant Speaking', color: 'blue' },
  waiting_for_next_command: { label: 'Listening (Active Session)', color: 'green' },
  navigating: { label: 'Navigating to Page', color: 'blue' },
  filling_form: { label: 'Filling Form', color: 'yellow' },
  waiting_for_confirmation: { label: 'Waiting for Confirmation', color: 'yellow' },
  saving_transaction: { label: 'Saving Transaction', color: 'blue' },
  printing: { label: 'Printing', color: 'blue' },
  completed: { label: 'Completed', color: 'green' },
  paused: { label: 'Paused', color: 'gray' },
  user_stopped: { label: 'Stopped', color: 'gray' },
  disconnected: { label: 'Disconnected', color: 'red' },
  recovering: { label: 'Recovering Mic…', color: 'yellow' },
  error: { label: 'Error', color: 'red' },
  disabled: { label: 'Voice Off', color: 'gray' },
};

export function GlobalVoiceBar() {
  const va = useVoiceAssistant();
  const [expanded, setExpanded] = useState(false);
  const [devDiagOpen, setDevDiagOpen] = useState(false);
  const [manualText, setManualText] = useState('');

  const meta = STATE_META[va.state];
  const canCaptureNext = va.enabled && va.micRunning && !va.isAssistantSpeaking;

  async function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cmd = manualText.trim();
    if (!cmd) return;
    setManualText('');
    await va.submitCommand(cmd, true);
  }

  return (
    <div data-voice-assistant-chrome="true" className="no-print border-t bg-white shadow-2xl z-40" style={{ borderColor: 'var(--border)' }}>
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
                  : va.conversationActive
                    ? 'bg-indigo-600 ring-2 ring-indigo-200'
                    : 'bg-emerald-600'
                : 'bg-slate-500 hover:bg-indigo-600'
            }`}
            title={va.micRunning ? 'Pause Voice Listening' : 'Start / Resume Voice Listening'}
          >
            {va.micRunning ? <Mic size={16} /> : <MicOff size={16} />}
          </button>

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
            placeholder='Type command (e.g. "Open customers")'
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
            <button onClick={va.disableVoice} className="px-2 py-1 rounded-lg hover:bg-red-50 text-red-600 text-xs" title="Turn Voice Off">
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
        <div className="px-4 py-3 border-t bg-slate-50 space-y-3 text-xs" style={{ borderColor: 'var(--border)' }}>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <div className="font-bold text-slate-700 flex items-center justify-between">
                <span className="flex items-center gap-1.5"><Cpu size={14} /> Conversation &amp; Engine Context</span>
                <button
                  onClick={() => setDevDiagOpen((v) => !v)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-200 hover:bg-slate-300 text-slate-800 text-[11px]"
                >
                  <Bug size={11} /> {devDiagOpen ? 'Hide Diagnostics' : 'Dev Diagnostics'}
                </button>
              </div>
              <div>
                <strong>Session:</strong> {va.conversationActive ? 'Continuous Active Conversation' : 'Standby ("SYSTEM")'}
              </div>
              <div>
                <strong>Page / Form:</strong> <code>{va.currentPage}</code> {va.currentForm ? `(${va.currentForm})` : ''}
              </div>
              <div>
                <strong>Task / Action:</strong> {va.currentTask} — {va.currentAction}
              </div>
              {va.missingInfo && (
                <div className="text-amber-700">
                  <strong>Missing:</strong> {va.missingInfo}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span>Lang:</span>
                <select
                  value={va.language}
                  onChange={(e) => va.setLanguage(e.target.value as 'en' | 'ur' | 'auto')}
                  className="px-2 py-1 rounded border bg-white text-xs"
                >
                  <option value="auto">Auto-Detect Urdu/EN (Whisper)</option>
                  <option value="ur">Urdu (Whisper)</option>
                  <option value="en">English / Roman Urdu</option>
                </select>
                <span>Output:</span>
                <select
                  value={va.outputMode}
                  onChange={(e) => va.setOutputMode(e.target.value as 'preserve' | 'english' | 'urdu')}
                  className="px-2 py-1 rounded border bg-white text-xs"
                >
                  <option value="preserve">Preserve Spoken</option>
                  <option value="english">English Script</option>
                  <option value="urdu">Urdu Script</option>
                </select>
                <button onClick={va.clearConversation} className="px-2 py-1 rounded border bg-white hover:bg-slate-100 text-[11px]">
                  Clear History
                </button>
              </div>
            </div>

            <div className="lg:col-span-2 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-700">Conversation Log</span>
                {va.actionQueue.length > 0 && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-indigo-700">
                    <ListChecks size={12} /> {va.actionQueue.filter((a) => a.status === 'completed').length}/{va.actionQueue.length} steps
                  </span>
                )}
              </div>
              {va.actionQueue.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {va.actionQueue.map((q) => (
                    <span
                      key={q.id}
                      className={`px-2 py-0.5 rounded border text-[11px] ${
                        q.status === 'completed'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : q.status === 'running'
                            ? 'bg-blue-50 border-blue-200 text-blue-800'
                            : q.status === 'waiting_for_user'
                              ? 'bg-amber-50 border-amber-200 text-amber-800'
                              : 'bg-white border-slate-200 text-slate-500'
                      }`}
                    >
                      {q.rawClause} ({q.status})
                    </span>
                  ))}
                </div>
              )}
              <div className="bg-white border rounded-lg p-2.5 h-28 overflow-y-auto space-y-1" style={{ borderColor: 'var(--border)' }}>
                {va.history.length === 0 ? (
                  <div className="text-slate-400">
                    Say &ldquo;SYSTEM&rdquo; once to start a continuous conversation across all ERP pages.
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

          {/* Developer Diagnostics Panel */}
          {devDiagOpen && (
            <div className="bg-slate-900 text-slate-100 rounded-xl p-3 font-mono text-[11px] grid grid-cols-1 md:grid-cols-3 gap-1.5">
              <div>Active Session Status: {va.state} ({va.conversationActive ? 'continuous' : 'standby'})</div>
              <div>Microphone Status: {va.micRunning ? (va.isSpeakingAudio ? 'Capturing Speech' : 'Listening') : 'Stopped'}</div>
              <div>Speech Engine: {va.engineStatus?.available ? 'whisper.cpp (local)' : 'unavailable'}</div>
              <div>Service Status: {va.engineStatus?.serverRunning ? 'whisper-server running' : 'on-demand CLI'}</div>
              <div>Language / Model: {va.language} / {va.engineStatus?.modelName || 'none'}</div>
              <div>Recognition Restart Count: {va.restartCount}</div>
              <div>Current Page: {va.currentPage}</div>
              <div>Current Form: {va.currentForm || 'none'}</div>
              <div>Current Task: {va.currentTask}</div>
              <div>Current Action: {va.currentAction}</div>
              <div>Assistant Speaking: {va.isAssistantSpeaking ? 'Yes' : 'No'}</div>
              <div>Can Capture Next Command: {canCaptureNext ? 'Yes' : 'No'}</div>
              <div className="md:col-span-3">Latest Recognized Transcript: {va.transcript || '—'}</div>
              <div className="md:col-span-3">Final Transcript: {va.finalTranscript || '—'}</div>
              <div className="md:col-span-2">Current Interpreted Intent: {va.interpretedCommand || '—'}</div>
              <div>Last Successful Op: {va.lastSuccessOp || '—'}</div>
              <div className="md:col-span-3">
                Field States: {Object.keys(va.fieldStates).length ? Object.entries(va.fieldStates).map(([k, v]) => `${k}=${v}`).join(' | ') : 'none'}
              </div>
              <div className="md:col-span-3 text-red-300">
                Last Error: {va.errorMessage || 'None'}
                {va.errorLog.length > 0 ? ` | Recent: ${va.errorLog.slice(-2).map((e) => `[${e.time}] ${e.message}`).join('; ')}` : ''}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
