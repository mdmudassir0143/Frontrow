// Weekly memory backup: your voice, people and history (never API keys) as a JSON file in Downloads.
import { kvSet } from './db';
import { exportMemory } from './engine';

type Download = (o: { url: string; filename: string; saveAs: boolean; conflictAction: 'overwrite' }) => Promise<unknown>;

/** Build the backup as a data URL (service workers can't make blob URLs) and hand it to `download`. */
export async function backupNow(download: Download, now = new Date()): Promise<string> {
  const data = JSON.stringify(await exportMemory());
  const bytes = new TextEncoder().encode(data);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const file = `Frontrow backups/frontrow-${now.toISOString().slice(0, 10)}.json`;
  await download({ url: `data:application/json;base64,${btoa(bin)}`, filename: file, saveAs: false, conflictAction: 'overwrite' });
  await kvSet('lastBackup', now.getTime());
  return file;
}
