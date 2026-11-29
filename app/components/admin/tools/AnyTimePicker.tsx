'use client';

import React, { useEffect, useRef, useState } from 'react';
import { FieldError, Notice } from './AdminSheet';
import { checkSchedule, readFailure, type ScheduleCheck, type ScheduleConflict } from '@/lib/admin-tools-service';

/*
 * "Any time": the 24-hour picker Admin uses to move a visit to a time of
 * their own choosing (Reschedule, 2026-11-28). A start to the minute (New
 * York), a length from 15 minutes to 24 hours, and a technician, with each
 * technician's visits at that time from GET /api/admin/visits/schedule-check.
 * Choosing a busy technician shows what they have and cannot be saved; the
 * visit stays where it is. The server repeats every check on save.
 *
 * excludeBookingId: the visit being moved, which never conflicts with itself.
 * doubleBooking: offer "Double-book anyway" (off unless a screen opts in;
 * the same start minute can never be double-booked).
 */

export type AnyTimeValue = { time: string; duration: number; technicianId: string; allowDouble: boolean };

const labelClass = 'mb-1 block text-[13px] font-semibold text-adm-ink';
const inputClass = 'adm-input';
export const DURATIONS = [...Array.from({ length: 40 }, (_, i) => (i + 1) * 15), 660, 720, 840, 960, 1200, 1440];

export const isValidTime = (time: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time);

export function durationLabel(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function clock(iso: string) {
  return new Date(iso).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
}

export function conflictText(c: ScheduleConflict) {
  const who = c.bookingNumber ? `#${c.bookingNumber}${c.customerName ? ` ${c.customerName}` : ''}` : c.customerName || 'A held time';
  return `${clock(c.start)}–${clock(c.end)} · ${who}${c.service ? ` · ${c.service}` : ''}`;
}

/** The schedule answer is for exactly this day, start and length (not one still on its way for an earlier entry). */
export function scheduleMatches(schedule: ScheduleCheck | null, date: string, value: AnyTimeValue): schedule is ScheduleCheck {
  if (!schedule || !date || !isValidTime(value.time)) return false;
  const start = new Date(schedule.start);
  const ymd = start.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const hm = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(start);
  return ymd === date && hm === value.time && schedule.durationMinutes === value.duration;
}

/** What the picker's state allows: the conflicts that apply now, and whether it can be saved. */
export function anyTimeState(date: string, value: AnyTimeValue, rawSchedule: ScheduleCheck | null, serverConflicts: ScheduleConflict[] | null) {
  const schedule = scheduleMatches(rawSchedule, date, value) ? rawSchedule : null;
  const tech = schedule?.technicians.find((t) => t.id === value.technicianId) || null;
  const conflicts = serverConflicts || tech?.conflicts || [];
  const sameStart = conflicts.some((c) => schedule && new Date(c.start).getTime() === new Date(schedule.start).getTime());
  const ready = !!date && isValidTime(value.time) && !!schedule && !schedule.past && !!value.technicianId && !sameStart && (conflicts.length === 0 || value.allowDouble);
  return { tech, conflicts, sameStart, ready };
}

export default function AnyTimePicker({
  date,
  value,
  onChange,
  onSchedule,
  serverConflicts = null,
  excludeBookingId,
  doubleBooking = false,
  errors = {},
}: {
  date: string;
  value: AnyTimeValue;
  /** Every change. A change of time, length or technician also clears a confirmation and the server's conflicts (the parent's job). */
  onChange: (next: AnyTimeValue, cause: 'time' | 'duration' | 'technician' | 'confirm' | 'auto') => void;
  onSchedule: (schedule: ScheduleCheck | null) => void;
  serverConflicts?: ScheduleConflict[] | null;
  excludeBookingId?: string;
  doubleBooking?: boolean;
  errors?: Record<string, string>;
}) {
  const [schedule, setSchedule] = useState<ScheduleCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  // The latest props, for the schedule answer that arrives after a render.
  const latest = useRef(value);
  const report = useRef(onSchedule);
  const change = useRef(onChange);
  useEffect(() => {
    latest.current = value;
    report.current = onSchedule;
    change.current = onChange;
  });

  const valid = isValidTime(value.time);
  useEffect(() => {
    if (!date || !valid) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setChecking(true);
      setSchedule(null);
      report.current(null);
      checkSchedule({ date, time: value.time, durationMinutes: value.duration, ...(excludeBookingId ? { excludeBookingId } : {}) }, controller.signal)
        .then((result) => {
          setSchedule(result);
          setError('');
          report.current(result);
          const current = latest.current.technicianId;
          if (!current || !result.technicians.some((t) => t.id === current)) {
            const free = result.technicians.find((t) => !t.conflicts.length && t.isDefault) || result.technicians.find((t) => !t.conflicts.length);
            const pick = (free || result.technicians[0])?.id || '';
            if (pick) change.current({ ...latest.current, technicianId: pick, allowDouble: false }, 'auto');
          }
        })
        .catch((err) => {
          if (!controller.signal.aborted) setError(readFailure(err).message);
        })
        .finally(() => {
          if (!controller.signal.aborted) setChecking(false);
        });
    }, 250);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [date, value.time, value.duration, valid, excludeBookingId]);

  const shown = scheduleMatches(schedule, date, value) ? schedule : null;
  const { tech, conflicts, sameStart } = anyTimeState(date, value, shown, serverConflicts);

  return (
    <div className="space-y-3" data-any-time="">
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className={labelClass}>Start (New York)</span>
          <input type="time" step={60} value={value.time} onChange={(e) => onChange({ ...value, time: e.target.value.slice(0, 5), allowDouble: false }, 'time')} className={inputClass} data-input="manual-time" />
          <FieldError message={errors.time} />
        </label>
        <label className="block">
          <span className={labelClass}>Length</span>
          <select value={value.duration} onChange={(e) => onChange({ ...value, duration: Number(e.target.value), allowDouble: false }, 'duration')} className={inputClass} data-input="duration">
            {(DURATIONS.includes(value.duration) ? DURATIONS : [...DURATIONS, value.duration].sort((a, b) => a - b)).map((m) => (
              <option key={m} value={m}>
                {durationLabel(m)}
              </option>
            ))}
          </select>
          <FieldError message={errors.durationMinutes} />
        </label>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {date && valid && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {(checking || (!shown && !error)) && <span className="text-slate-500" data-checking="">Checking the schedule…</span>}
            {shown && (
              <span className="font-semibold text-slate-700" data-window="">
                {clock(shown.start)} – {clock(shown.end)}
                {new Date(shown.end).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) !== date ? ' (next day)' : ''}
              </span>
            )}
            {shown?.outsidePublicHours && (
              <span className="rounded-full bg-violet-100 px-2 py-0.5 font-semibold text-violet-900" data-outside-hours="">
                Outside public hours
              </span>
            )}
          </div>
          {shown?.past && <Notice tone="error">That time has already passed.</Notice>}
          {shown && (
            <div>
              <span className={labelClass}>Technician</span>
              <div role="radiogroup" aria-label="Technician" className="space-y-2">
                {shown.technicians.map((t) => {
                  const on = value.technicianId === t.id;
                  return (
                    <label
                      key={t.id}
                      className={`flex min-h-[48px] cursor-pointer items-start gap-3 rounded-xl border px-3 py-2 ${on ? 'border-sky-500 bg-sky-50 ring-2 ring-sky-200' : 'border-slate-200 bg-white'}`}
                      data-technician={t.id}
                      data-busy={t.conflicts.length ? 'true' : 'false'}
                    >
                      <input type="radio" name="technician" className="mt-1 h-4 w-4" checked={on} onChange={() => onChange({ ...value, technicianId: t.id, allowDouble: false }, 'technician')} />
                      <span className="min-w-0 text-sm">
                        <span className="block font-semibold text-slate-900">
                          {t.name}
                          <span className="font-normal text-slate-500"> · {t.position}</span>
                        </span>
                        <span className={`block text-xs ${t.conflicts.length ? 'font-semibold text-amber-800' : 'text-emerald-700'}`}>
                          {t.conflicts.length ? `Busy: ${t.conflicts.map(conflictText).join('; ')}` : 'Free then'}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
              <FieldError message={errors.technicianId} />
            </div>
          )}
          {tech && conflicts.length > 0 && (
            <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3" data-conflict="">
              <div className="text-sm font-semibold text-amber-950">
                {tech.name} already has {conflicts.length === 1 ? 'a visit' : `${conflicts.length} visits`} at this time
              </div>
              <ul className="list-disc pl-5 text-sm text-amber-950">
                {conflicts.map((c, i) => (
                  <li key={`${c.bookingId || 'hold'}-${i}`}>{conflictText(c)}</li>
                ))}
              </ul>
              {sameStart ? (
                <div className="text-sm font-semibold text-red-700">Same start minute: choose another minute or another technician.</div>
              ) : !doubleBooking ? (
                <div className="text-sm font-semibold text-amber-950" data-conflict-keep="">
                  Choose another time or another technician. Nothing changes until you save a free time.
                </div>
              ) : (
                <label className="flex min-h-[44px] items-center gap-3 text-sm font-semibold text-amber-950">
                  <input type="checkbox" className="h-5 w-5" checked={value.allowDouble} onChange={(e) => onChange({ ...value, allowDouble: e.target.checked }, 'confirm')} data-input="allow-double" />
                  Double-book {tech.name} anyway
                </label>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
