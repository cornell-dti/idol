import { useCallback, useEffect, useRef, useState } from 'react';
import type { AttendanceLocation } from 'common-types/attendance';
import { AttendanceAPI, AttendanceSemester } from '../../API/AttendanceAPI';

/** Leaflet delegates to the browser permission prompt. Only locate after an explicit action. */
export async function currentLocation(): Promise<AttendanceLocation> {
  const { map } = await import('leaflet');
  const locator = map(document.createElement('div'), {
    zoomControl: false,
    attributionControl: false
  });
  return new Promise((resolve, reject) => {
    locator.once('locationfound', (e) => {
      locator.remove();
      resolve({ latitude: e.latlng.lat, longitude: e.latlng.lng });
    });
    locator.once('locationerror', (e) => {
      locator.remove();
      reject(
        new Error(
          e.code === 1
            ? 'Allow location access and try again.'
            : 'Could not determine your location. Try again.'
        )
      );
    });
    locator.locate({ enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  });
}

export function useAttendance<T>(load: (id: string) => Promise<T>) {
  const [{ semesters, semester }, setSelection] = useState<{
    semesters?: AttendanceSemester[];
    semester: string;
  }>({ semester: '' });
  const [result, setResult] = useState<{ id: string; data: T }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [revision, refresh] = useState(0);
  const loading = !error && (!semesters || (Boolean(semester) && result?.id !== semester));
  const setSemester = (id: string) => setSelection((selection) => ({ ...selection, semester: id }));
  useEffect(() => {
    let current = true;
    AttendanceAPI.listSemesters()
      .then((list) => {
        if (current) {
          setSelection((selection) => ({
            semesters: list,
            semester: selection.semester || (list.find((s) => s.isActive) ?? list[0])?.id || ''
          }));
        }
      })
      .catch((e) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [revision]);
  useEffect(() => {
    if (!semester) return undefined;
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    const read = async () => {
      try {
        const data = await load(semester);
        if (current) setResult({ id: semester, data });
      } catch (e) {
        if (current) setError(e instanceof Error ? e.message : 'Could not load attendance.');
      } finally {
        if (current) timer = setTimeout(read, 20000);
      }
    };
    read();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [semester, revision, load]);
  const run = async (action: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Attendance request failed.');
    } finally {
      lock.current = false;
      setBusy(false);
      refresh((n) => n + 1);
    }
  };
  const retry = useCallback(() => {
    setError('');
    refresh((n) => n + 1);
  }, []);
  return {
    semesters: semesters ?? [],
    semester,
    setSemester,
    data: result?.id === semester ? result.data : undefined,
    loading,
    busy,
    error,
    run,
    retry
  };
}
