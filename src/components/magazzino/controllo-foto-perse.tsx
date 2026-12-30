"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

// Avvia da solo il controllo delle foto perse all'apertura del Magazzino (una volta al giorno),
// senza bloccare la pagina. Si vede qualcosa solo se il controllo non riesce.
export function ControlloFotoPerse() {
  const router = useRouter();
  const [fallito, setFallito] = useState(false);

  useEffect(() => {
    fetch("/api/foto-perse", { method: "POST" })
      .then((r) => r.json())
      .then(({ esito }: { esito: string }) => {
        if (esito === "fatto") router.refresh();
        if (esito === "non_riuscito") setFallito(true);
      })
      .catch(() => setFallito(true));
  }, [router]);

  return fallito ? (
    <p className="mb-3 text-xs text-muted-foreground">Controllo foto perse non riuscito: riprovo alla prossima apertura.</p>
  ) : null;
}
