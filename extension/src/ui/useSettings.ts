// The stored settings for a page with switches. A change shows at once and is
// stored after that. A read that began before the change was stored would
// bring the old value back for a moment, so it is ignored.

import { useEffect, useRef, useState } from 'preact/hooks';
import { getSettings, updateSettings, type Settings } from '../shared/storage.ts';

/** `version` changes with the storage. */
export function useSettings(version: number): [Settings, (patch: Partial<Omit<Settings, 'schemaVersion'>>) => void] {
  const [settings, set] = useState<Settings>({ schemaVersion: 1 });
  const changes = useRef(0);
  const storing = useRef(0);
  const read = async () => {
    const before = changes.current;
    const stored = await getSettings();
    if (!storing.current && before === changes.current) set(stored);
  };
  useEffect(() => void read(), [version]);
  const change = (patch: Partial<Omit<Settings, 'schemaVersion'>>) => {
    changes.current++;
    storing.current++;
    set((cur) => ({ ...cur, ...patch }));
    void updateSettings(patch).finally(() => {
      storing.current--;
      void read();
    });
  };
  return [settings, change];
}
