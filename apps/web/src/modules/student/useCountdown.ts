import { useEffect, useRef, useState } from 'react';

export function useCountdown(
  closesAt: string | null,
  serverOffsetMs: number,
  onZero: () => void,
): number | null {
  const [now, setNow] = useState(() => Date.now());
  const notifiedDeadline = useRef<string | null>(null);

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  const remainingMs =
    closesAt === null ? null : Math.max(0, Date.parse(closesAt) - (now + serverOffsetMs));

  useEffect(() => {
    if (notifiedDeadline.current !== closesAt) {
      notifiedDeadline.current = null;
    }

    if (closesAt !== null && remainingMs === 0 && notifiedDeadline.current !== closesAt) {
      notifiedDeadline.current = closesAt;
      onZero();
    }
  }, [closesAt, remainingMs, onZero]);

  return remainingMs;
}
