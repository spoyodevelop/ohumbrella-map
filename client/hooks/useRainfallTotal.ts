import { useEffect, useState } from "react";
import {
  loadRainfallTotal,
  type RainfallTotalResponse,
} from "../api/rainfallTotal";

// 레이어를 처음 켤 때 한 번만 불러온다. 관측은 한 시간에 한 번만 더해진다.
export function useRainfallTotal(enabled: boolean) {
  const [data, setData] = useState<RainfallTotalResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    if (!enabled || data) return;
    let isEffectActive = true;
    loadRainfallTotal()
      .then((loaded) => {
        if (isEffectActive) {
          setData(loaded);
          setErrorMessage("");
        }
      })
      .catch((reason: unknown) => {
        if (isEffectActive) {
          setErrorMessage(
            reason instanceof Error ? reason.message : String(reason),
          );
        }
      });
    return () => {
      isEffectActive = false;
    };
  }, [enabled, data]);

  return { data, errorMessage };
}
