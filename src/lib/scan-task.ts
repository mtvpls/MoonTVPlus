/* eslint-disable no-console */

import { db } from '@/lib/db';

export interface ScanTask {
  id: string;
  status: 'running' | 'completed' | 'failed';
  progress: { current: number; total: number; currentFolder?: string };
  result?: { total: number; new: number; existing: number; errors: number };
  error?: string;
  startTime: number;
  endTime?: number;
  leaseUntil?: number;
  leaseToken?: string;
}

const KEY_PREFIX = 'openlist.scan-task.';
const TASK_TTL = 60 * 60 * 1000;
const key = (id: string) => `${KEY_PREFIX}${id}`;

async function save(task: ScanTask): Promise<void> {
  await db.setGlobalValue(key(task.id), JSON.stringify(task));
}

export async function createScanTask(): Promise<string> {
  const id = `scan_${Date.now()}_${Math.random().toString(36).substring(2, 10)}`;
  await save({
    id,
    status: 'running',
    progress: { current: 0, total: 0 },
    result: { total: 0, new: 0, existing: 0, errors: 0 },
    startTime: Date.now(),
  });
  return id;
}

export async function getScanTask(id: string): Promise<ScanTask | null> {
  const raw = await db.getGlobalValue(key(id));
  if (!raw) return null;
  try {
    const task = JSON.parse(raw) as ScanTask;
    const finishedAt = task.endTime || task.startTime;
    if (task.status !== 'running' && Date.now() - finishedAt > TASK_TTL) {
      await db.deleteGlobalValue(key(id));
      return null;
    }
    return task;
  } catch (error) {
    console.error(`[ScanTask] 无法解析任务 ${id}:`, error);
    return null;
  }
}

export async function updateScanTask(
  id: string,
  mutate: (task: ScanTask) => void
): Promise<ScanTask> {
  const task = await getScanTask(id);
  if (!task) throw new Error(`扫描任务不存在: ${id}`);
  mutate(task);
  await save(task);
  return task;
}

export async function updateScanTaskProgress(
  id: string,
  current: number,
  total: number,
  currentFolder?: string,
  counts?: Partial<NonNullable<ScanTask['result']>>
): Promise<void> {
  await updateScanTask(id, (task) => {
    task.progress = { current, total, currentFolder };
    task.result = {
      total,
      new: counts?.new ?? task.result?.new ?? 0,
      existing: counts?.existing ?? task.result?.existing ?? 0,
      errors: counts?.errors ?? task.result?.errors ?? 0,
    };
  });
}

export async function completeScanTask(
  id: string,
  result: NonNullable<ScanTask['result']>
): Promise<void> {
  await updateScanTask(id, (task) => {
    task.status = 'completed';
    task.progress = { current: result.total, total: result.total };
    task.result = result;
    task.endTime = Date.now();
    delete task.leaseToken;
    delete task.leaseUntil;
  });
}

export async function failScanTask(id: string, error: string): Promise<void> {
  await updateScanTask(id, (task) => {
    task.status = 'failed';
    task.error = error;
    task.endTime = Date.now();
    delete task.leaseToken;
    delete task.leaseUntil;
  });
}

export async function acquireScanLease(
  id: string,
  durationMs = 25_000
): Promise<string | null> {
  const task = await getScanTask(id);
  if (!task || task.status !== 'running') return null;
  if (task.leaseUntil && task.leaseUntil > Date.now()) return null;
  const token = `${Date.now()}_${Math.random().toString(36).substring(2)}`;
  task.leaseToken = token;
  task.leaseUntil = Date.now() + durationMs;
  await save(task);
  const confirmed = await getScanTask(id);
  return confirmed?.leaseToken === token ? token : null;
}

export async function releaseScanLease(id: string, token: string): Promise<void> {
  const task = await getScanTask(id);
  if (!task || task.leaseToken !== token) return;
  delete task.leaseToken;
  delete task.leaseUntil;
  await save(task);
}

export async function cleanupOldTasks(): Promise<void> {
  // Persistent records are expired lazily by getScanTask().
  return;
}
