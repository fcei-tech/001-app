"use client";

import { Layers } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { etichettaSupporto } from "@/lib/supporto";

// Filtro per supporto (Magazzino e picker): se ne scelgono uno o piu', basta che lo sku ne abbia uno.
export function FiltroSupporto({
  opzioni,
  valore,
  onChange,
}: {
  opzioni: string[];
  valore: string[];
  onChange: (v: string[]) => void;
}) {
  const etichetta = valore.length === 0 ? "Tutti" : valore.length === 1 ? etichettaSupporto(valore[0]) : valore.join(", ");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" className="w-full justify-start font-normal" aria-label="Filtro supporto">
          <Layers /> <span className="truncate">{etichetta}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-96 overflow-y-auto">
        {opzioni.map((o) => (
          <DropdownMenuCheckboxItem
            key={o}
            checked={valore.includes(o)}
            onCheckedChange={(v) => onChange(v === true ? [...valore, o] : valore.filter((x) => x !== o))}
            onSelect={(e) => e.preventDefault()}
          >
            {etichettaSupporto(o)}
          </DropdownMenuCheckboxItem>
        ))}
        {valore.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={(e) => { e.preventDefault(); onChange([]); }}>Togli il filtro supporto</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
